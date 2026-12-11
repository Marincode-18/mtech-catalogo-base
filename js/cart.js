// js/cart.js
const STORAGE_KEY = 'mtech_catalogo_cart';
const ARCGIS_BASE = 'https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer';

let carrito = [];
let configTienda = {
    nombre_negocio: 'Tienda',
    whatsapp: '584120000000',
    moneda: 'USD',
    simbolo_moneda: '$',
    tasa_efectiva: 50,
    tasa_bcv: 50,
    mostrar_bs: true
};

// Estado del mapa de Delivery
let mapaLeaflet = null;
let capaCalles = null;
let capaSatelite = null;
let esVistaSatelite = false;
let ubicacionDelivery = null; // { lat, lng, texto }
let ubicacionTemporal = null;
let ignorarSiguienteMoveEnd = false;
let timerSugerencias = null;
let timerReverse = null;

function obtenerTasaActiva() {
    return Number(configTienda.tasa_efectiva || configTienda.tasa_bcv || 50);
}

function obtenerSimbolo() {
    return configTienda.simbolo_moneda || (configTienda.moneda === 'EUR' ? '€' : '$');
}

function formatearMoneda(monto) {
    return Number(monto).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

function formatearBs(monto) {
    const totalBs = Number(monto) * obtenerTasaActiva();
    return totalBs.toLocaleString('es-VE', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

function guardarEnStorage() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(carrito));
}

function cargarDeStorage() {
    try {
        const guardado = localStorage.getItem(STORAGE_KEY);
        carrito = guardado ? JSON.parse(guardado) : [];
    } catch {
        carrito = [];
    }
}

function mostrarToast(texto) {
    const contenedor = document.getElementById('toast-container');
    if (!contenedor) return;

    const toast = document.createElement('div');
    toast.className = 'toast-item px-4 py-2.5 rounded-xl text-xs font-semibold shadow-lg border flex items-center gap-2';
    toast.style.backgroundColor = 'var(--bg-tarjeta)';
    toast.style.borderColor = 'var(--color-primario)';
    toast.style.color = 'var(--texto-principal)';
    toast.innerHTML = `<span class="w-2 h-2 rounded-full" style="background-color: var(--color-primario);"></span><span>${texto}</span>`;

    contenedor.appendChild(toast);
    setTimeout(() => toast.remove(), 2200);
}

export function agregarAlCarrito(producto) {
    const existente = carrito.find(item => item.id === producto.id);
    if (existente) {
        existente.cantidad += 1;
    } else {
        carrito.push({
            id: producto.id,
            nombre: producto.nombre,
            precio_usd: Number(producto.precio_usd),
            imagen_url: producto.imagen_url || '',
            cantidad: 1
        });
    }
    guardarEnStorage();
    renderCarrito();
    mostrarToast(`Agregado: ${producto.nombre}`);
}

function cambiarCantidad(id, delta) {
    const item = carrito.find(p => p.id === id);
    if (!item) return;

    item.cantidad += delta;
    if (item.cantidad <= 0) {
        carrito = carrito.filter(p => p.id !== id);
    }
    guardarEnStorage();
    renderCarrito();
}

function vaciarCarrito() {
    carrito = [];
    guardarEnStorage();
    renderCarrito();
}

function abrirDrawer() {
    document.getElementById('cart-overlay')?.classList.remove('hidden');
    document.getElementById('cart-drawer')?.classList.add('open');
}

function cerrarDrawer() {
    document.getElementById('cart-overlay')?.classList.add('hidden');
    document.getElementById('cart-drawer')?.classList.remove('open');
}

// ==========================================
// MAPA INTERACTIVO (CAPAS GOOGLE + ARCGIS)
// ==========================================
function formatearLugarPhoton(props = {}) {
    return [props.name, props.street, props.district, props.city, props.state]
        .filter(Boolean)
        .filter((v, i, arr) => arr.indexOf(v) === i)
        .join(', ');
}

function escaparHtml(str = '') {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function consultarDireccionEnVivo(lat, lng) {
    const labelDir = document.getElementById('map-resolved-address');
    if (labelDir) labelDir.textContent = 'Detectando dirección...';

    clearTimeout(timerReverse);
    timerReverse = setTimeout(async () => {
        let texto = '';

        // 1. Intento principal: ArcGIS World Geocoder (mejor cobertura en Venezuela)
        try {
            const res = await fetch(`${ARCGIS_BASE}/reverseGeocode?f=json&location=${lng},${lat}&langCode=es`);
            const data = await res.json();
            if (data?.address) {
                texto = data.address.LongLabel || data.address.Match_addr ||
                    [data.address.Address, data.address.Neighborhood, data.address.City, data.address.Region]
                        .filter(Boolean)
                        .join(', ');
            }
        } catch { /* cae al respaldo */ }

        // 2. Respaldo: Photon
        if (!texto) {
            try {
                const res = await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}`);
                const data = await res.json();
                texto = formatearLugarPhoton(data?.features?.[0]?.properties);
            } catch { /* mostrar coordenadas */ }
        }

        if (ubicacionTemporal) ubicacionTemporal.texto = texto;
        if (labelDir) {
            labelDir.textContent = texto || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
        }
    }, 380);
}

function centrarMapaEn(lat, lng, zoom = 17, textoConocido = '') {
    if (!mapaLeaflet) return;
    clearTimeout(timerReverse);

    const centroActual = mapaLeaflet.getCenter();
    const seMovera = centroActual.distanceTo([lat, lng]) > 2 || mapaLeaflet.getZoom() !== zoom;

    ubicacionTemporal = { lat, lng, texto: textoConocido };

    if (textoConocido) {
        const labelDir = document.getElementById('map-resolved-address');
        if (labelDir) labelDir.textContent = textoConocido;
        ignorarSiguienteMoveEnd = seMovera;
        mapaLeaflet.setView([lat, lng], zoom, { animate: true });
    } else {
        ignorarSiguienteMoveEnd = false;
        mapaLeaflet.setView([lat, lng], zoom, { animate: true });
        if (!seMovera) {
            consultarDireccionEnVivo(lat, lng);
        }
    }
}

function abrirModalMapa() {
    const modal = document.getElementById('map-modal');
    if (!modal || !window.L) {
        mostrarToast('El mapa aún se está cargando, intenta de nuevo');
        return;
    }
    modal.classList.remove('hidden');

    if (!mapaLeaflet) {
        const centroInicial = ubicacionDelivery
            ? [ubicacionDelivery.lat, ubicacionDelivery.lng]
            : [10.2353, -67.5911];

        mapaLeaflet = window.L.map('delivery-map', { zoomControl: true }).setView(centroInicial, 16);

        capaCalles = window.L.tileLayer('https://mt{s}.google.com/vt/lyrs=m&hl=es&x={x}&y={y}&z={z}', {
            maxZoom: 20,
            subdomains: ['0', '1', '2', '3'],
            attribution: '&copy; Google Maps'
        });

        capaSatelite = window.L.tileLayer('https://mt{s}.google.com/vt/lyrs=y&hl=es&x={x}&y={y}&z={z}', {
            maxZoom: 20,
            subdomains: ['0', '1', '2', '3'],
            attribution: '&copy; Google Maps'
        });

        capaCalles.addTo(mapaLeaflet);

        const pin = document.getElementById('center-pin');
        const sombra = document.getElementById('center-pin-shadow');

        mapaLeaflet.on('dragstart', () => {
            ignorarSiguienteMoveEnd = false;
        });

        mapaLeaflet.on('movestart', () => {
            ocultarSugerenciasMapa();
            pin?.classList.add('dragging');
            sombra?.classList.add('dragging');
        });

        mapaLeaflet.on('moveend', () => {
            pin?.classList.remove('dragging');
            sombra?.classList.remove('dragging');

            if (ignorarSiguienteMoveEnd) {
                ignorarSiguienteMoveEnd = false;
                return;
            }

            const c = mapaLeaflet.getCenter();
            ubicacionTemporal = { lat: c.lat, lng: c.lng, texto: '' };
            consultarDireccionEnVivo(c.lat, c.lng);
        });

        ubicacionTemporal = {
            lat: centroInicial[0],
            lng: centroInicial[1],
            texto: ubicacionDelivery?.texto || ''
        };

        if (ubicacionTemporal.texto) {
            const labelDir = document.getElementById('map-resolved-address');
            if (labelDir) labelDir.textContent = ubicacionTemporal.texto;
        } else {
            consultarDireccionEnVivo(centroInicial[0], centroInicial[1]);
        }
    } else if (ubicacionDelivery) {
        centrarMapaEn(ubicacionDelivery.lat, ubicacionDelivery.lng, 17, ubicacionDelivery.texto || '');
    }

    setTimeout(() => mapaLeaflet.invalidateSize(), 180);
}

function alternarCapaMapa() {
    if (!mapaLeaflet || !capaCalles || !capaSatelite) return;
    esVistaSatelite = !esVistaSatelite;

    if (esVistaSatelite) {
        mapaLeaflet.removeLayer(capaCalles);
        capaSatelite.addTo(mapaLeaflet);
    } else {
        mapaLeaflet.removeLayer(capaSatelite);
        capaCalles.addTo(mapaLeaflet);
    }

    const btn = document.getElementById('btn-toggle-map-layer');
    if (btn) btn.textContent = esVistaSatelite ? 'Calles' : 'Satélite';
}

function ocultarSugerenciasMapa() {
    const box = document.getElementById('map-suggestions');
    if (box) {
        box.innerHTML = '';
        box.classList.add('hidden');
    }
}

async function geocodificarArcGIS(texto, magicKey = '') {
    const centro = mapaLeaflet ? mapaLeaflet.getCenter() : { lat: 10.2353, lng: -67.5911 };
    const params = new URLSearchParams({
        f: 'json',
        SingleLine: texto,
        countryCode: 'VEN',
        location: `${centro.lng},${centro.lat}`,
        maxLocations: '1'
    });
    if (magicKey) params.set('magicKey', magicKey);

    const res = await fetch(`${ARCGIS_BASE}/findAddressCandidates?${params.toString()}`);
    const data = await res.json();
    const candidato = data?.candidates?.[0];
    if (!candidato?.location) return null;

    return {
        lat: candidato.location.y,
        lng: candidato.location.x,
        texto: candidato.address || texto
    };
}

async function buscarSugerenciasMapa(texto, seleccionarPrimera = false) {
    const consulta = (texto || '').trim();
    const box = document.getElementById('map-suggestions');
    if (consulta.length < 3) {
        ocultarSugerenciasMapa();
        return;
    }

    const centro = mapaLeaflet ? mapaLeaflet.getCenter() : { lat: 10.2353, lng: -67.5911 };

    // Si el usuario presionó Buscar o Enter, resolvemos directo al mejor candidato
    if (seleccionarPrimera) {
        const btn = document.getElementById('btn-map-search');
        if (btn) {
            btn.disabled = true;
            btn.textContent = '...';
        }
        try {
            let destino = await geocodificarArcGIS(consulta);

            if (!destino) {
                const resPh = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(consulta)}&lat=${centro.lat}&lon=${centro.lng}&limit=1`);
                const dataPh = await resPh.json();
                const feat = dataPh?.features?.[0];
                if (feat?.geometry?.coordinates) {
                    destino = {
                        lat: feat.geometry.coordinates[1],
                        lng: feat.geometry.coordinates[0],
                        texto: formatearLugarPhoton(feat.properties) || consulta
                    };
                }
            }

            if (destino) {
                centrarMapaEn(destino.lat, destino.lng, 17, destino.texto);
                ocultarSugerenciasMapa();
                mostrarToast('Zona encontrada. Ajusta el pin en tu punto exacto.');
            } else {
                mostrarToast('No se encontró esa dirección. Prueba agregando la ciudad.');
            }
        } catch {
            mostrarToast('Error buscando la dirección. Desliza el mapa manualmente.');
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.textContent = 'Buscar';
            }
        }
        return;
    }

    // Autocompletado en vivo mientras escribe: ArcGIS suggest -> respaldo Photon
    try {
        const params = new URLSearchParams({
            f: 'json',
            text: consulta,
            countryCode: 'VEN',
            location: `${centro.lng},${centro.lat}`,
            maxSuggestions: '5'
        });

        const res = await fetch(`${ARCGIS_BASE}/suggest?${params.toString()}`);
        const data = await res.json();
        const sugerencias = (data?.suggestions || []).filter(s => !s.isCollection);

        if (sugerencias.length > 0 && box) {
            box.innerHTML = sugerencias.map(s => {
                const partes = s.text.split(',');
                const titulo = partes[0]?.trim() || s.text;
                const detalle = partes.slice(1).join(',').trim() || s.text;
                return `
                    <button type="button" data-arcgis-key="${escaparHtml(s.magicKey)}" data-arcgis-text="${escaparHtml(s.text)}"
                            class="w-full text-left px-3 py-2 text-xs border-b last:border-b-0 hover:opacity-80 transition block"
                            style="border-color: var(--borde-suave);">
                        <p class="font-semibold truncate">${escaparHtml(titulo)}</p>
                        <p class="text-[11px] truncate" style="color: var(--texto-secundario);">${escaparHtml(detalle)}</p>
                    </button>
                `;
            }).join('');
            box.classList.remove('hidden');
            return;
        }
    } catch { /* intenta con Photon */ }

    // Respaldo autocompletado Photon
    try {
        const resPh = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(consulta)}&lat=${centro.lat}&lon=${centro.lng}&limit=5`);
        const dataPh = await resPh.json();
        const features = dataPh?.features || [];

        if (features.length === 0 || !box) {
            ocultarSugerenciasMapa();
            return;
        }

        box.innerHTML = features.map(f => {
            const titulo = f.properties.name || f.properties.street || 'Ubicación';
            const detalle = formatearLugarPhoton(f.properties);
            const [lng, lat] = f.geometry.coordinates;
            return `
                <button type="button" data-sug-lat="${lat}" data-sug-lng="${lng}" data-sug-txt="${escaparHtml(detalle)}"
                        class="w-full text-left px-3 py-2 text-xs border-b last:border-b-0 hover:opacity-80 transition block"
                        style="border-color: var(--borde-suave);">
                    <p class="font-semibold truncate">${escaparHtml(titulo)}</p>
                    <p class="text-[11px] truncate" style="color: var(--texto-secundario);">${escaparHtml(detalle)}</p>
                </button>
            `;
        }).join('');
        box.classList.remove('hidden');
    } catch {
        ocultarSugerenciasMapa();
    }
}

function cerrarModalMapa() {
    ocultarSugerenciasMapa();
    document.getElementById('map-modal')?.classList.add('hidden');
}

function usarGpsActual() {
    if (!navigator.geolocation) {
        mostrarToast('Tu navegador no soporta GPS');
        return;
    }
    mostrarToast('Buscando tu ubicación GPS...');
    navigator.geolocation.getCurrentPosition(
        (pos) => {
            centrarMapaEn(pos.coords.latitude, pos.coords.longitude, 18);
            mostrarToast('Ubicación GPS encontrada');
        },
        () => {
            mostrarToast('No se pudo obtener el GPS. Busca tu sector o desliza el mapa.');
        },
        { enableHighAccuracy: true, timeout: 10000 }
    );
}

function confirmarUbicacionMapa() {
    if (!ubicacionTemporal && mapaLeaflet) {
        const c = mapaLeaflet.getCenter();
        ubicacionTemporal = { lat: c.lat, lng: c.lng, texto: '' };
    }
    if (!ubicacionTemporal) return;

    ubicacionDelivery = { ...ubicacionTemporal };
    const label = document.getElementById('map-btn-label');
    if (label) {
        const textoCorto = ubicacionDelivery.texto
            ? (ubicacionDelivery.texto.length > 36 ? `${ubicacionDelivery.texto.slice(0, 36)}...` : ubicacionDelivery.texto)
            : '';
        label.textContent = textoCorto ? `✓ ${textoCorto}` : 'Ubicación seleccionada ✓ (Cambiar)';
    }
    cerrarModalMapa();
    mostrarToast('Ubicación de delivery guardada');
}

// ==========================================
// RENDER Y DESPACHO A WHATSAPP
// ==========================================
function renderCarrito() {
    const badge = document.getElementById('cart-count');
    const lista = document.getElementById('cart-items');
    const vacio = document.getElementById('cart-empty');
    const footer = document.getElementById('cart-footer');
    const elTotalUsd = document.getElementById('cart-total-usd');
    const elTotalBs = document.getElementById('cart-total-bs');

    const simbolo = obtenerSimbolo();
    const totalItems = carrito.reduce((acc, item) => acc + item.cantidad, 0);
    if (badge) badge.textContent = totalItems;

    if (!lista || !vacio || !footer) return;

    if (carrito.length === 0) {
        lista.innerHTML = '';
        vacio.classList.remove('hidden');
        footer.classList.add('hidden');
        return;
    }

    vacio.classList.add('hidden');
    footer.classList.remove('hidden');

    let totalDivisa = 0;
    lista.innerHTML = carrito.map(item => {
        const subtotal = item.precio_usd * item.cantidad;
        totalDivisa += subtotal;

        return `
            <div class="p-3 rounded-xl border flex items-center justify-between gap-3"
                 style="background-color: var(--bg-principal); border-color: var(--borde-suave);">
                <div class="min-w-0 flex-1">
                    <p class="font-semibold text-sm truncate">${item.nombre}</p>
                    <p class="text-xs font-bold mt-0.5" style="color: var(--color-primario);">
                        ${simbolo}${formatearMoneda(subtotal)}
                        ${configTienda.mostrar_bs ? `<span class="font-normal ml-1" style="color: var(--texto-secundario);">(Bs ${formatearBs(subtotal)})</span>` : ''}
                    </p>
                </div>
                <div class="flex items-center gap-1.5">
                    <button data-qty-minus="${item.id}" class="w-7 h-7 rounded-lg border flex items-center justify-center text-sm font-bold hover:opacity-80"
                            style="background-color: var(--bg-tarjeta); border-color: var(--borde-suave);">-</button>
                    <span class="w-6 text-center text-xs font-bold">${item.cantidad}</span>
                    <button data-qty-plus="${item.id}" class="w-7 h-7 rounded-lg border flex items-center justify-center text-sm font-bold hover:opacity-80"
                            style="background-color: var(--bg-tarjeta); border-color: var(--borde-suave);">+</button>
                </div>
            </div>
        `;
    }).join('');

    if (elTotalUsd) elTotalUsd.textContent = `${simbolo}${formatearMoneda(totalDivisa)}`;
    if (elTotalBs) {
        elTotalBs.textContent = configTienda.mostrar_bs ? `Bs ${formatearBs(totalDivisa)}` : '';
    }
}

function enviarPedidoWhatsApp(e) {
    e.preventDefault();
    if (carrito.length === 0) return;

    const nombre = document.getElementById('client-name')?.value.trim();
    const entrega = document.getElementById('delivery-type')?.value;
    const referencia = document.getElementById('delivery-address')?.value.trim();
    const pago = document.getElementById('payment-method')?.value;
    const notas = document.getElementById('order-notes')?.value.trim();

    if (!nombre) {
        mostrarToast('Escribe tu nombre para enviar el pedido');
        return;
    }

    if (entrega === 'Delivery' && !ubicacionDelivery && !referencia) {
        mostrarToast('Selecciona tu ubicación en el mapa o escribe un punto de referencia');
        return;
    }

    const simbolo = obtenerSimbolo();
    const codMoneda = configTienda.moneda === 'EUR' ? 'EUR' : 'USD';

    let totalDivisa = 0;
    const lineasProductos = carrito.map(item => {
        const sub = item.precio_usd * item.cantidad;
        totalDivisa += sub;
        return `• ${item.cantidad}x ${item.nombre} — ${simbolo}${formatearMoneda(sub)}`;
    }).join('\n');

    let mensaje = `*NUEVO PEDIDO — ${configTienda.nombre_negocio}*\n\n`;
    mensaje += `*Cliente:* ${nombre}\n`;
    mensaje += `*Entrega:* ${entrega}\n`;

    if (entrega === 'Delivery') {
        if (ubicacionDelivery) {
            const lat = ubicacionDelivery.lat.toFixed(6);
            const lng = ubicacionDelivery.lng.toFixed(6);
            mensaje += `*Ubicación GPS:* https://maps.google.com/?q=${lat},${lng}\n`;
        }
        if (referencia) {
            mensaje += `*Punto de referencia:* ${referencia}\n`;
        }
    }

    mensaje += `*Método de pago:* ${pago}\n\n`;
    mensaje += `*Detalle del pedido:*\n${lineasProductos}\n\n`;
    mensaje += `*Total ${codMoneda}:* ${simbolo}${formatearMoneda(totalDivisa)}`;
    if (configTienda.mostrar_bs) {
        mensaje += `\n*Total Ref. Bs:* Bs ${formatearBs(totalDivisa)}`;
    }
    if (notas) {
        mensaje += `\n\n*Nota:* ${notas}`;
    }

    const numeroLimpio = String(configTienda.whatsapp || '').replace(/\D/g, '');
    const url = `https://wa.me/${numeroLimpio}?text=${encodeURIComponent(mensaje)}`;
    window.open(url, '_blank');
}

export function iniciarCarrito(config) {
    if (config) configTienda = { ...configTienda, ...config };
    cargarDeStorage();
    renderCarrito();

    document.getElementById('btn-open-cart')?.addEventListener('click', abrirDrawer);
    document.getElementById('btn-close-cart')?.addEventListener('click', cerrarDrawer);
    document.getElementById('cart-overlay')?.addEventListener('click', cerrarDrawer);
    document.getElementById('btn-clear-cart')?.addEventListener('click', vaciarCarrito);
    document.getElementById('checkout-form')?.addEventListener('submit', enviarPedidoWhatsApp);

    // Eventos del mapa de Delivery
    document.getElementById('btn-open-map')?.addEventListener('click', abrirModalMapa);
    document.getElementById('btn-close-map')?.addEventListener('click', cerrarModalMapa);
    document.getElementById('btn-gps-location')?.addEventListener('click', usarGpsActual);
    document.getElementById('btn-confirm-map')?.addEventListener('click', confirmarUbicacionMapa);
    document.getElementById('btn-toggle-map-layer')?.addEventListener('click', alternarCapaMapa);

    document.getElementById('map-modal')?.addEventListener('click', (e) => {
        if (!e.target.closest('#map-suggestions') && !e.target.closest('#map-search-input')) {
            ocultarSugerenciasMapa();
        }
    });

    document.getElementById('btn-map-search')?.addEventListener('click', () => {
        buscarSugerenciasMapa(document.getElementById('map-search-input')?.value, true);
    });

    document.getElementById('map-search-input')?.addEventListener('input', (e) => {
        clearTimeout(timerSugerencias);
        timerSugerencias = setTimeout(() => buscarSugerenciasMapa(e.target.value, false), 320);
    });

    document.getElementById('map-search-input')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            buscarSugerenciasMapa(e.target.value, true);
        } else if (e.key === 'Escape') {
            ocultarSugerenciasMapa();
        }
    });

    document.getElementById('map-suggestions')?.addEventListener('click', async (e) => {
        const itemArc = e.target.closest('[data-arcgis-key]');
        if (itemArc) {
            const texto = itemArc.dataset.arcgisText || '';
            const key = itemArc.dataset.arcgisKey || '';
            const input = document.getElementById('map-search-input');
            if (input) input.value = texto;
            ocultarSugerenciasMapa();
            try {
                const destino = await geocodificarArcGIS(texto, key);
                if (destino) {
                    centrarMapaEn(destino.lat, destino.lng, 17, destino.texto);
                } else {
                    mostrarToast('No se pudo ubicar ese resultado');
                }
            } catch {
                mostrarToast('Error ubicando la dirección seleccionada');
            }
            return;
        }

        const itemPh = e.target.closest('[data-sug-lat]');
        if (itemPh) {
            const input = document.getElementById('map-search-input');
            if (input) input.value = itemPh.dataset.sugTxt || '';
            centrarMapaEn(parseFloat(itemPh.dataset.sugLat), parseFloat(itemPh.dataset.sugLng), 17, itemPh.dataset.sugTxt || '');
            ocultarSugerenciasMapa();
        }
    });

    const selectEntrega = document.getElementById('delivery-type');
    const wrapDireccion = document.getElementById('delivery-address-wrap');
    selectEntrega?.addEventListener('change', (e) => {
        wrapDireccion?.classList.toggle('hidden', e.target.value !== 'Delivery');
    });

    document.getElementById('cart-items')?.addEventListener('click', (e) => {
        const btnMinus = e.target.closest('[data-qty-minus]');
        const btnPlus = e.target.closest('[data-qty-plus]');
        if (btnMinus) cambiarCantidad(btnMinus.dataset.qtyMinus, -1);
        if (btnPlus) cambiarCantidad(btnPlus.dataset.qtyPlus, 1);
    });
}