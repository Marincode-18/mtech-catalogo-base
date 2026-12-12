// js/catalog.js
import { supabase } from './supabaseClient.js';
import { agregarAlCarrito } from './cart.js';

let todosLosProductos = [];
let categoriaActiva = 'todas';
let textoBusqueda = '';
let tasaActual = 50;
let mostrarBolivares = true;
let simboloMoneda = '$';
let nombreTienda = 'Catálogo';

let observerCarrusel = null;
const intervalosCarrusel = new Map();
let intervalosAnuncios = [];

function formatearMoneda(monto) {
    return Number(monto).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

function formatearBs(monto, tasa) {
    const totalBs = Number(monto) * Number(tasa);
    return totalBs.toLocaleString('es-VE', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

function obtenerMultimediaProducto(prod) {
    if (Array.isArray(prod.multimedia) && prod.multimedia.length > 0) {
        return prod.multimedia.filter(m => m && m.url);
    }
    if (prod.imagen_url) {
        return [{ type: 'image', url: prod.imagen_url }];
    }
    return [];
}

function limpiarCarruseles() {
    intervalosCarrusel.forEach(id => clearInterval(id));
    intervalosCarrusel.clear();
    if (observerCarrusel) {
        observerCarrusel.disconnect();
        observerCarrusel = null;
    }
}

function activarSwipeTactil(elemento, onSiguiente, onAnterior) {
    let inicioX = 0;
    let inicioY = 0;

    elemento.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) return;
        inicioX = e.touches[0].clientX;
        inicioY = e.touches[0].clientY;
    }, { passive: true });

    elemento.addEventListener('touchend', (e) => {
        if (!e.changedTouches.length) return;
        const deltaX = e.changedTouches[0].clientX - inicioX;
        const deltaY = e.changedTouches[0].clientY - inicioY;

        // Solo cambia de slide si el gesto fue claramente horizontal
        if (Math.abs(deltaX) > 40 && Math.abs(deltaX) > Math.abs(deltaY)) {
            if (deltaX < 0) onSiguiente();
            else onAnterior();
        }
    }, { passive: true });
}

function renderContenidoAnuncio(ad, esMovil = false) {
    const color = ad.color || 'var(--color-primario)';
    const tagApertura = ad.enlace
        ? `<a href="${ad.enlace}" target="_blank" rel="noopener" class="block w-full">`
        : `<div class="w-full">`;
    const tagCierre = ad.enlace ? '</a>' : '</div>';

    if (ad.imagen_url) {
        const claseMarco = esMovil
            ? 'w-full aspect-[16/6] sm:aspect-[21/7] overflow-hidden'
            : 'w-full aspect-[9/16] max-h-[540px] overflow-hidden';

        return `
            ${tagApertura}
                <div class="${claseMarco}">
                    <img src="${ad.imagen_url}" alt="${ad.titulo || 'Anuncio'}"
                         class="w-full h-full object-cover block">
                </div>
                ${ad.titulo ? `<div class="p-2.5"><p class="font-bold text-xs">${ad.titulo}</p>${ad.subtitulo ? `<p class="text-[11px] mt-0.5" style="color: var(--texto-secundario);">${ad.subtitulo}</p>` : ''}</div>` : ''}
            ${tagCierre}
        `;
    }

    return `
        ${tagApertura}
            <div class="p-3.5" style="border-top: 3px solid ${color};">
                ${ad.etiqueta ? `<span class="inline-block text-[10px] font-extrabold tracking-wider px-2 py-0.5 rounded-full mb-1.5" style="background-color: ${color}22; color: ${color};">${ad.etiqueta}</span>` : ''}
                <p class="font-bold text-sm leading-snug">${ad.titulo || ''}</p>
                ${ad.subtitulo ? `<p class="text-xs mt-1 leading-relaxed" style="color: var(--texto-secundario);">${ad.subtitulo}</p>` : ''}
            </div>
        ${tagCierre}
    `;
}

function montarCarruselAnuncios(contenedor, lista, esMovil = false) {
    if (!contenedor) return;

    if (!lista || lista.length === 0) {
        contenedor.innerHTML = '';
        contenedor.classList.add(esMovil ? 'hidden' : 'xl:hidden');
        return;
    }

    contenedor.classList.remove(esMovil ? 'hidden' : 'xl:hidden');
    const tieneVarios = lista.length > 1;

    const slidesHtml = lista.map((ad, idx) => `
        <div class="ad-slide ${idx === 0 ? '' : 'hidden'} w-full">
            ${renderContenidoAnuncio(ad, esMovil)}
        </div>
    `).join('');

    const flechasHtml = tieneVarios ? `
        <button type="button" data-ad-dir="-1" aria-label="Anuncio anterior"
                class="absolute left-2 top-1/2 -translate-y-1/2 z-10 w-7 h-7 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/80 transition">
            <i data-lucide="chevron-left" class="w-4 h-4"></i>
        </button>
        <button type="button" data-ad-dir="1" aria-label="Siguiente anuncio"
                class="absolute right-2 top-1/2 -translate-y-1/2 z-10 w-7 h-7 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/80 transition">
            <i data-lucide="chevron-right" class="w-4 h-4"></i>
        </button>
    ` : '';

    const dotsHtml = tieneVarios ? `
        <div class="flex items-center justify-center gap-1.5 mt-2">
            ${lista.map((_, idx) => `
                <button type="button" data-ad-to="${idx}" aria-label="Ir al anuncio ${idx + 1}"
                        class="carousel-dot ad-dot ${idx === 0 ? 'activo' : ''}"></button>
            `).join('')}
        </div>
    ` : '';

    contenedor.innerHTML = `
        <div class="ad-carousel-box w-full" data-ad-idx="0" data-paused="false">
            <div class="ad-card relative rounded-2xl overflow-hidden">
                ${slidesHtml}
                ${flechasHtml}
            </div>
            ${dotsHtml}
        </div>
    `;

    if (!tieneVarios) return;

    const box = contenedor.querySelector('.ad-carousel-box');
    const cambiarSlide = (nuevo) => {
        const slides = box.querySelectorAll('.ad-slide');
        const dots = box.querySelectorAll('.ad-dot');
        const idx = ((nuevo % slides.length) + slides.length) % slides.length;
        box.dataset.adIdx = String(idx);
        slides.forEach((s, i) => s.classList.toggle('hidden', i !== idx));
        dots.forEach((d, i) => d.classList.toggle('activo', i === idx));
    };

    box.addEventListener('click', (e) => {
        const btnDir = e.target.closest('[data-ad-dir]');
        if (btnDir) {
            cambiarSlide(Number(box.dataset.adIdx || 0) + Number(btnDir.dataset.adDir));
            return;
        }
        const btnDot = e.target.closest('[data-ad-to]');
        if (btnDot) {
            cambiarSlide(Number(btnDot.dataset.adTo));
        }
    });

    activarSwipeTactil(
        box,
        () => cambiarSlide(Number(box.dataset.adIdx || 0) + 1),
        () => cambiarSlide(Number(box.dataset.adIdx || 0) - 1)
    );

    box.addEventListener('mouseenter', () => { box.dataset.paused = 'true'; });
    box.addEventListener('mouseleave', () => { box.dataset.paused = 'false'; });

    const timer = setInterval(() => {
        if (box.dataset.paused === 'true') return;
        cambiarSlide(Number(box.dataset.adIdx || 0) + 1);
    }, 4500);
    intervalosAnuncios.push(timer);
}

function renderAnuncios(anuncios) {
    intervalosAnuncios.forEach(t => clearInterval(t));
    intervalosAnuncios = [];

    const activos = Array.isArray(anuncios) ? anuncios.filter(a => a && a.activo !== false) : [];
    const pcIzq = activos.filter(a => (a.dispositivo || 'pc') === 'pc' && a.posicion !== 'der');
    const pcDer = activos.filter(a => (a.dispositivo || 'pc') === 'pc' && a.posicion === 'der');
    const movil = activos.filter(a => a.dispositivo === 'movil');

    montarCarruselAnuncios(document.getElementById('ads-desktop-left'), pcIzq, false);
    montarCarruselAnuncios(document.getElementById('ads-desktop-right'), pcDer, false);
    montarCarruselAnuncios(document.getElementById('ads-mobile-top'), movil, true);
    lucide.createIcons();
}

export async function iniciarCatalogo(config) {
    tasaActual = Number(config?.tasa_efectiva || config?.tasa_bcv || 50);
    mostrarBolivares = config?.mostrar_bs !== false;
    simboloMoneda = config?.simbolo_moneda || '$';
    nombreTienda = config?.nombre_negocio || 'Catálogo';

    renderAnuncios(config?.anuncios || []);

    const [{ data: categorias, error: errCat }, { data: productos, error: errProd }] = await Promise.all([
        supabase.from('categorias').select('*').eq('activa', true).order('orden', { ascending: true }),
        supabase.from('productos')
            .select('*')
            .eq('disponible', true)
            .order('destacado', { ascending: false })
            .order('created_at', { ascending: false })
    ]);

    const grid = document.getElementById('products-grid');
    if (errCat || errProd) {
        grid.innerHTML = '<p class="text-red-500 text-sm">No se pudieron cargar los productos desde Supabase.</p>';
        return;
    }

    todosLosProductos = productos || [];
    renderCategorias(categorias || []);
    renderProductos();
    configurarEventos();
}

function renderCategorias(categorias) {
    const contenedor = document.getElementById('categories-container');
    if (!contenedor) return;

    const hayDestacados = todosLosProductos.some(p => p.destacado === true);

    const botones = [
        { id: 'todas', nombre: 'Todos' },
        ...(hayDestacados ? [{ id: 'destacados', nombre: '★ Destacados' }] : []),
        ...categorias.map(c => ({ id: c.id, nombre: c.nombre }))
    ];

    contenedor.innerHTML = botones.map(cat => {
        const activa = categoriaActiva === cat.id;
        return `
            <button data-cat="${cat.id}"
                class="cat-pill px-4 py-1.5 rounded-full text-sm whitespace-nowrap ${activa ? 'activa' : ''}">
                ${cat.nombre}
            </button>
        `;
    }).join('');

    contenedor.querySelectorAll('.cat-pill').forEach(btn => {
        btn.addEventListener('click', () => {
            categoriaActiva = btn.dataset.cat;
            renderCategorias(categorias);
            renderProductos();
        });
    });
}

function reproducirVideoDesdeInicio(video) {
    if (!video) return;
    video.currentTime = 0;
    const promesa = video.play();
    if (promesa && typeof promesa.catch === 'function') {
        promesa.catch(() => { /* ignorar bloqueo de autoplay */ });
    }
}

function cambiarSlideTarjeta(tarjeta, nuevoIndice) {
    const slides = tarjeta.querySelectorAll('.media-slide');
    const dots = tarjeta.querySelectorAll('.carousel-dot');
    if (slides.length <= 1) return;

    const total = slides.length;
    const idx = ((nuevoIndice % total) + total) % total;
    tarjeta.dataset.slideIdx = String(idx);

    slides.forEach((slide, i) => {
        const activo = i === idx;
        slide.classList.toggle('hidden', !activo);
        const video = slide.querySelector('video');
        if (video) {
            if (activo) {
                reproducirVideoDesdeInicio(video);
            } else {
                video.pause();
                video.currentTime = 0;
            }
        }
    });

    dots.forEach((dot, i) => {
        dot.classList.toggle('activo', i === idx);
    });
}

function activarCarruselesAutomaticos() {
    limpiarCarruseles();
    const tarjetas = document.querySelectorAll('.product-card');
    if (tarjetas.length === 0) return;

    observerCarrusel = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            const tarjeta = entry.target;
            const prodId = tarjeta.dataset.prodId;
            const tieneCarrusel = tarjeta.dataset.hasCarousel === 'true';
            const videoActivo = tarjeta.querySelector('.media-slide:not(.hidden) video');

            if (entry.isIntersecting) {
                if (videoActivo) {
                    reproducirVideoDesdeInicio(videoActivo);
                }

                if (tieneCarrusel && !intervalosCarrusel.has(prodId)) {
                    const idTimer = setInterval(() => {
                        if (tarjeta.dataset.paused === 'true') return;
                        const vidActual = tarjeta.querySelector('.media-slide:not(.hidden) video');
                        // Si el usuario quitó el silencio para ver el video con audio, no cambiar de slide
                        if (vidActual && !vidActual.paused && !vidActual.muted) return;

                        const actual = Number(tarjeta.dataset.slideIdx || 0);
                        cambiarSlideTarjeta(tarjeta, actual + 1);
                    }, 4500);
                    intervalosCarrusel.set(prodId, idTimer);
                }
            } else {
                if (videoActivo) {
                    videoActivo.pause();
                    videoActivo.currentTime = 0;
                }
                const idTimer = intervalosCarrusel.get(prodId);
                if (idTimer) {
                    clearInterval(idTimer);
                    intervalosCarrusel.delete(prodId);
                }
            }
        });
    }, { threshold: 0.55 });

    tarjetas.forEach(tarjeta => {
        const tieneCarrusel = tarjeta.dataset.hasCarousel === 'true';
        const tieneVideo = Boolean(tarjeta.querySelector('video'));

        if (tieneCarrusel || tieneVideo) {
            observerCarrusel.observe(tarjeta);
        }

        if (tieneCarrusel) {
            tarjeta.addEventListener('mouseenter', () => { tarjeta.dataset.paused = 'true'; });
            tarjeta.addEventListener('mouseleave', () => { tarjeta.dataset.paused = 'false'; });

            const zonaMedia = tarjeta.querySelector('.media-swipe-zone');
            if (zonaMedia) {
                activarSwipeTactil(
                    zonaMedia,
                    () => cambiarSlideTarjeta(tarjeta, Number(tarjeta.dataset.slideIdx || 0) + 1),
                    () => cambiarSlideTarjeta(tarjeta, Number(tarjeta.dataset.slideIdx || 0) - 1)
                );
            }
        }
    });
}

function renderProductos() {
    const grid = document.getElementById('products-grid');
    if (!grid) return;

    const filtrados = todosLosProductos.filter(prod => {
        const coincideCategoria =
            categoriaActiva === 'todas' ||
            (categoriaActiva === 'destacados'
                ? prod.destacado === true
                : prod.categoria_id === categoriaActiva);

        const consulta = textoBusqueda.trim().toLowerCase();
        const coincideTexto = !consulta ||
            prod.nombre.toLowerCase().includes(consulta) ||
            (prod.descripcion || '').toLowerCase().includes(consulta);

        return coincideCategoria && coincideTexto;
    });

    if (filtrados.length === 0) {
        limpiarCarruseles();
        grid.innerHTML = '<p class="text-sm col-span-full" style="color: var(--texto-secundario);">No se encontraron productos con ese filtro.</p>';
        return;
    }

    grid.innerHTML = filtrados.map(prod => {
        const medios = obtenerMultimediaProducto(prod);
        const tieneCarrusel = medios.length > 1;

        const badgeDestacado = prod.destacado
            ? `<span class="absolute top-2.5 left-2.5 z-10 px-2.5 py-1 rounded-full text-[11px] font-bold shadow-md text-zinc-950"
                     style="background-color: var(--color-primario);">★ Destacado</span>`
            : '';

        const btnShare = `
            <button type="button" data-share-id="${prod.id}" title="Compartir producto"
                    class="btn-share-prod absolute top-2.5 right-2.5 z-10 p-1.5 rounded-full bg-black/55 text-white hover:bg-black/80 transition">
                <i data-lucide="share-2" class="w-3.5 h-3.5"></i>
            </button>
        `;

        let mediaHtml = '';
        if (medios.length > 0) {
            const slidesHtml = medios.map((m, idx) => {
                if (m.type === 'video') {
                    return `
                        <div class="media-slide ${idx === 0 ? '' : 'hidden'} w-full h-full relative">
                            <video src="${m.url}" muted loop playsinline controls preload="metadata"
                                   class="w-full h-full object-cover bg-black"></video>
                        </div>
                    `;
                }
                return `
                    <div class="media-slide ${idx === 0 ? '' : 'hidden'} w-full h-full cursor-zoom-in"
                         data-open-media="${prod.id}" data-media-idx="${idx}">
                        <img src="${m.url}" alt="${prod.nombre}" loading="lazy"
                             class="product-img w-full h-full object-cover">
                    </div>
                `;
            }).join('');

            const controlesFlechas = tieneCarrusel ? `
                <button type="button" data-slide-dir="-1"
                        class="btn-slide-nav absolute left-2 top-1/2 -translate-y-1/2 z-10 w-7 h-7 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/80 transition">
                    <i data-lucide="chevron-left" class="w-4 h-4"></i>
                </button>
                <button type="button" data-slide-dir="1"
                        class="btn-slide-nav absolute right-2 top-1/2 -translate-y-1/2 z-10 w-7 h-7 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/80 transition">
                    <i data-lucide="chevron-right" class="w-4 h-4"></i>
                </button>
            ` : '';

            const puntitos = tieneCarrusel ? `
                <div class="flex items-center justify-center gap-1.5 mt-2.5">
                    ${medios.map((_, idx) => `
                        <button type="button" data-slide-to="${idx}" aria-label="Imagen ${idx + 1}"
                                class="carousel-dot ${idx === 0 ? 'activo' : ''}"></button>
                    `).join('')}
                </div>
            ` : '';

            mediaHtml = `
                <div class="mb-3">
                    <div class="media-swipe-zone relative aspect-square w-full overflow-hidden rounded-xl border"
                         style="background-color: var(--bg-sutil); border-color: var(--borde-suave);">
                        ${badgeDestacado}
                        ${btnShare}
                        ${slidesHtml}
                        ${controlesFlechas}
                    </div>
                    ${puntitos}
                </div>
            `;
        } else {
            mediaHtml = `
                <div class="relative aspect-square w-full rounded-xl mb-3 border flex items-center justify-center text-xs font-medium"
                     style="background-color: var(--bg-sutil); border-color: var(--borde-suave); color: var(--texto-secundario);">
                    ${badgeDestacado}
                    ${btnShare}
                    Sin imagen
                </div>
            `;
        }

        const bsHtml = mostrarBolivares
            ? `<p class="text-xs" style="color: var(--texto-secundario);">Bs ${formatearBs(prod.precio_usd, tasaActual)}</p>`
            : '';

        return `
            <article class="product-card rounded-2xl p-3.5 flex flex-col justify-between"
                     data-prod-id="${prod.id}" data-slide-idx="0" data-has-carousel="${tieneCarrusel}">
                <div>
                    ${mediaHtml}
                    <h3 data-open-detail="${prod.id}" class="font-bold text-base mb-1 cursor-pointer hover:underline">${prod.nombre}</h3>
                    <p data-open-detail="${prod.id}" class="text-xs mb-2 line-clamp-2 cursor-pointer" style="color: var(--texto-secundario);">${prod.descripcion || ''}</p>
                    <button type="button" data-open-detail="${prod.id}"
                            class="text-[11px] font-semibold mb-3 inline-flex items-center gap-1 hover:underline"
                            style="color: var(--color-primario);">
                        <span>${Array.isArray(prod.detalles) && prod.detalles.length > 0 ? `Ver especificaciones (${prod.detalles.length})` : 'Ver detalles'}</span>
                        <i data-lucide="chevron-right" class="w-3.5 h-3.5"></i>
                    </button>
                </div>
                <div class="flex items-end justify-between gap-3 pt-3 border-t" style="border-color: var(--borde-suave);">
                    <div>
                        <span class="text-lg font-extrabold" style="color: var(--color-primario);">${simboloMoneda}${formatearMoneda(prod.precio_usd)}</span>
                        ${bsHtml}
                    </div>
                    <button data-add-id="${prod.id}"
                            class="btn-add-cart btn-primary px-3.5 py-2 rounded-xl text-xs font-bold">
                        Agregar
                    </button>
                </div>
            </article>
        `;
    }).join('');

    lucide.createIcons();
    activarCarruselesAutomaticos();
}

function escaparHtml(str = '') {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function cerrarModalDetalle() {
    const modal = document.getElementById('product-detail-modal');
    const contenedor = document.getElementById('product-detail-content');
    if (contenedor) {
        contenedor.querySelectorAll('video').forEach(v => v.pause());
        contenedor.innerHTML = '';
    }
    modal?.classList.add('hidden');
}

function cambiarSlideDetalle(box, nuevoIndice) {
    const slides = box.querySelectorAll('.detail-slide');
    const dots = box.querySelectorAll('.detail-dot');
    if (slides.length <= 1) return;

    const idx = ((nuevoIndice % slides.length) + slides.length) % slides.length;
    box.dataset.detailIdx = String(idx);

    slides.forEach((slide, i) => {
        const activo = i === idx;
        slide.classList.toggle('hidden', !activo);
        const video = slide.querySelector('video');
        if (video) {
            if (activo) {
                reproducirVideoDesdeInicio(video);
            } else {
                video.pause();
                video.currentTime = 0;
            }
        }
    });

    dots.forEach((dot, i) => dot.classList.toggle('activo', i === idx));
}

function abrirModalDetalle(prod) {
    const modal = document.getElementById('product-detail-modal');
    const contenedor = document.getElementById('product-detail-content');
    if (!modal || !contenedor || !prod) return;

    const medios = obtenerMultimediaProducto(prod);
    const tieneCarrusel = medios.length > 1;
    const detalles = Array.isArray(prod.detalles)
        ? prod.detalles.filter(d => d && (d.etiqueta || d.valor))
        : [];

    let galeriaHtml = '';
    if (medios.length > 0) {
        const slidesHtml = medios.map((m, idx) => {
            if (m.type === 'video') {
                return `
                    <div class="detail-slide ${idx === 0 ? '' : 'hidden'} w-full h-full">
                        <div class="w-full h-full flex items-center justify-center bg-black">
                            <video src="${m.url}" muted loop playsinline controls preload="metadata"
                                   class="max-w-full max-h-full object-contain"></video>
                        </div>
                    </div>
                `;
            }
            return `
                <div class="detail-slide ${idx === 0 ? '' : 'hidden'} w-full h-full">
                    <div class="w-full h-full flex items-center justify-center p-3 cursor-zoom-in"
                         data-open-media="${prod.id}" data-media-idx="${idx}">
                        <img src="${m.url}" alt="${escaparHtml(prod.nombre)}"
                             class="max-w-full max-h-full w-auto h-auto object-contain rounded-lg">
                    </div>
                </div>
            `;
        }).join('');

        const flechas = tieneCarrusel ? `
            <button type="button" data-detail-dir="-1" aria-label="Anterior"
                    class="absolute left-2.5 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/85 transition">
                <i data-lucide="chevron-left" class="w-4 h-4"></i>
            </button>
            <button type="button" data-detail-dir="1" aria-label="Siguiente"
                    class="absolute right-2.5 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/85 transition">
                <i data-lucide="chevron-right" class="w-4 h-4"></i>
            </button>
        ` : '';

        const dots = tieneCarrusel ? `
            <div class="flex items-center justify-center gap-1.5 pt-2.5">
                ${medios.map((_, idx) => `
                    <button type="button" data-detail-to="${idx}" aria-label="Archivo ${idx + 1}"
                            class="carousel-dot detail-dot ${idx === 0 ? 'activo' : ''}"></button>
                `).join('')}
            </div>
        ` : '';

        galeriaHtml = `
            <div class="detail-carousel" data-detail-idx="0">
                <div class="detail-swipe-zone relative h-72 sm:h-80 w-full overflow-hidden border-b"
                     style="background-color: var(--bg-principal); border-color: var(--borde-suave);">
                    ${slidesHtml}
                    ${flechas}
                </div>
                ${dots}
            </div>
        `;
    }

    const detallesHtml = detalles.length > 0 ? `
        <div class="space-y-2 pt-3 border-t" style="border-color: var(--borde-suave);">
            <h4 class="text-xs font-bold uppercase tracking-wider" style="color: var(--texto-secundario);">
                Especificaciones / Información
            </h4>
            <div class="rounded-xl border overflow-hidden divide-y"
                 style="background-color: var(--bg-principal); border-color: var(--borde-suave);">
                ${detalles.map(d => `
                    <div class="px-3 py-2 text-xs flex items-start justify-between gap-4" style="border-color: var(--borde-suave);">
                        ${d.etiqueta
                            ? `<span class="shrink-0" style="color: var(--texto-secundario);">${escaparHtml(d.etiqueta)}</span>
                               <span class="font-semibold text-right break-words">${escaparHtml(d.valor)}</span>`
                            : `<span class="font-semibold break-words">${escaparHtml(d.valor)}</span>`
                        }
                    </div>
                `).join('')}
            </div>
        </div>
    ` : '';

    const bsHtml = mostrarBolivares
        ? `<p class="text-xs" style="color: var(--texto-secundario);">Bs ${formatearBs(prod.precio_usd, tasaActual)}</p>`
        : '';

    contenedor.innerHTML = `
        ${galeriaHtml}
        <div class="p-5 space-y-4">
            <div>
                ${prod.destacado ? `<span class="inline-block text-[10px] font-bold px-2 py-0.5 rounded-full mb-2 text-zinc-950" style="background-color: var(--color-primario);">★ Destacado</span>` : ''}
                <h3 class="font-bold text-lg leading-snug">${escaparHtml(prod.nombre)}</h3>
                <div class="mt-1.5 flex items-baseline gap-2.5 flex-wrap">
                    <span class="text-2xl font-extrabold" style="color: var(--color-primario);">${simboloMoneda}${formatearMoneda(prod.precio_usd)}</span>
                    ${bsHtml}
                </div>
            </div>

            ${prod.descripcion ? `
                <p class="text-xs leading-relaxed whitespace-pre-line" style="color: var(--texto-secundario);">${escaparHtml(prod.descripcion)}</p>
            ` : ''}

            ${detallesHtml}

            <div class="flex items-center gap-2 pt-2">
                <button type="button" data-detail-share="${prod.id}" title="Compartir producto"
                        class="p-2.5 rounded-xl border hover:opacity-80 transition"
                        style="background-color: var(--bg-principal); border-color: var(--borde-suave);">
                    <i data-lucide="share-2" class="w-4 h-4"></i>
                </button>
                <button type="button" data-detail-add="${prod.id}"
                        class="btn-primary flex-1 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2">
                    <i data-lucide="shopping-bag" class="w-4 h-4"></i>
                    Agregar al carrito
                </button>
            </div>
        </div>
    `;

    modal.classList.remove('hidden');
    lucide.createIcons();

    const primerVideo = contenedor.querySelector('.detail-slide:not(.hidden) video');
    if (primerVideo) reproducirVideoDesdeInicio(primerVideo);

    const zonaSwipe = contenedor.querySelector('.detail-swipe-zone');
    const boxCarrusel = contenedor.querySelector('.detail-carousel');
    if (zonaSwipe && boxCarrusel && tieneCarrusel) {
        activarSwipeTactil(
            zonaSwipe,
            () => cambiarSlideDetalle(boxCarrusel, Number(boxCarrusel.dataset.detailIdx || 0) + 1),
            () => cambiarSlideDetalle(boxCarrusel, Number(boxCarrusel.dataset.detailIdx || 0) - 1)
        );
    }
}

function abrirModalMultimedia(prod, idxInicial = 0) {
    const modal = document.getElementById('media-modal');
    const contenedor = document.getElementById('media-modal-content');
    const medios = obtenerMultimediaProducto(prod);
    const medio = medios[idxInicial];
    if (!modal || !contenedor || !medio) return;

    contenedor.innerHTML = medio.type === 'video'
        ? `<video src="${medio.url}" controls autoplay loop playsinline class="max-h-[75vh] max-w-full rounded-2xl"></video>
           <p class="text-white text-sm font-semibold">${prod.nombre}</p>`
        : `<img src="${medio.url}" alt="${prod.nombre}" class="max-h-[75vh] max-w-full object-contain rounded-2xl shadow-2xl">
           <p class="text-white text-sm font-semibold">${prod.nombre} — ${simboloMoneda}${formatearMoneda(prod.precio_usd)}</p>`;

    modal.classList.remove('hidden');
}

async function compartirContenido({ title, text, url }) {
    if (navigator.share) {
        try {
            await navigator.share({ title, text, url });
            return;
        } catch { /* usuario canceló */ }
    }
    try {
        await navigator.clipboard.writeText(`${text} ${url}`);
        alert('Enlace copiado al portapapeles.');
    } catch { /* sin permisos de portapapeles */ }
}

function configurarEventos() {
    const inputBuscar = document.getElementById('search-input');
    if (inputBuscar) {
        inputBuscar.addEventListener('input', (e) => {
            textoBusqueda = e.target.value;
            renderProductos();
        });
    }

    document.getElementById('btn-share-store')?.addEventListener('click', () => {
        compartirContenido({
            title: nombreTienda,
            text: `Mira el catálogo digital de ${nombreTienda}:`,
            url: window.location.href
        });
    });

    document.getElementById('btn-close-media')?.addEventListener('click', () => {
        document.getElementById('media-modal')?.classList.add('hidden');
        document.getElementById('media-modal-content').innerHTML = '';
    });

    document.getElementById('media-modal')?.addEventListener('click', (e) => {
        if (e.target.id === 'media-modal') {
            document.getElementById('media-modal').classList.add('hidden');
            document.getElementById('media-modal-content').innerHTML = '';
        }
    });

    // Eventos del modal de detalles del producto
    document.getElementById('btn-close-detail')?.addEventListener('click', cerrarModalDetalle);
    document.getElementById('product-detail-modal')?.addEventListener('click', (e) => {
        if (e.target.id === 'product-detail-modal') cerrarModalDetalle();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') cerrarModalDetalle();
    });

    document.getElementById('product-detail-content')?.addEventListener('click', (e) => {
        const btnAdd = e.target.closest('[data-detail-add]');
        if (btnAdd) {
            const prod = todosLosProductos.find(p => p.id === btnAdd.dataset.detailAdd);
            if (prod) agregarAlCarrito(prod);
            return;
        }

        const btnShare = e.target.closest('[data-detail-share]');
        if (btnShare) {
            const prod = todosLosProductos.find(p => p.id === btnShare.dataset.detailShare);
            if (prod) {
                compartirContenido({
                    title: prod.nombre,
                    text: `${prod.nombre} (${simboloMoneda}${formatearMoneda(prod.precio_usd)}) en ${nombreTienda}:`,
                    url: window.location.href
                });
            }
            return;
        }

        const btnDir = e.target.closest('[data-detail-dir]');
        if (btnDir) {
            const box = btnDir.closest('.detail-carousel');
            if (box) cambiarSlideDetalle(box, Number(box.dataset.detailIdx || 0) + Number(btnDir.dataset.detailDir));
            return;
        }

        const btnDot = e.target.closest('[data-detail-to]');
        if (btnDot) {
            const box = btnDot.closest('.detail-carousel');
            if (box) cambiarSlideDetalle(box, Number(btnDot.dataset.detailTo));
            return;
        }

        const mediaClick = e.target.closest('[data-open-media]');
        if (mediaClick) {
            const prod = todosLosProductos.find(p => p.id === mediaClick.dataset.openMedia);
            if (prod) abrirModalMultimedia(prod, Number(mediaClick.dataset.mediaIdx || 0));
        }
    });

    const grid = document.getElementById('products-grid');
    if (grid) {
        grid.addEventListener('click', (e) => {
            const btnAdd = e.target.closest('.btn-add-cart');
            if (btnAdd) {
                const producto = todosLosProductos.find(p => p.id === btnAdd.dataset.addId);
                if (producto) agregarAlCarrito(producto);
                return;
            }

            const btnShare = e.target.closest('.btn-share-prod');
            if (btnShare) {
                const prod = todosLosProductos.find(p => p.id === btnShare.dataset.shareId);
                if (prod) {
                    compartirContenido({
                        title: prod.nombre,
                        text: `${prod.nombre} (${simboloMoneda}${formatearMoneda(prod.precio_usd)}) en ${nombreTienda}:`,
                        url: window.location.href
                    });
                }
                return;
            }

            const btnNav = e.target.closest('.btn-slide-nav');
            if (btnNav) {
                const tarjeta = btnNav.closest('.product-card');
                const actual = Number(tarjeta.dataset.slideIdx || 0);
                cambiarSlideTarjeta(tarjeta, actual + Number(btnNav.dataset.slideDir));
                return;
            }

            const btnDot = e.target.closest('.carousel-dot');
            if (btnDot) {
                const tarjeta = btnDot.closest('.product-card');
                cambiarSlideTarjeta(tarjeta, Number(btnDot.dataset.slideTo));
                return;
            }

            const detailClick = e.target.closest('[data-open-detail]');
            if (detailClick) {
                const prod = todosLosProductos.find(p => p.id === detailClick.dataset.openDetail);
                if (prod) abrirModalDetalle(prod);
                return;
            }

            const mediaClick = e.target.closest('[data-open-media]');
            if (mediaClick) {
                const prod = todosLosProductos.find(p => p.id === mediaClick.dataset.openMedia);
                if (prod) abrirModalMultimedia(prod, Number(mediaClick.dataset.mediaIdx || 0));
            }
        });
    }
}