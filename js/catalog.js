// js/catalog.js
import { supabase } from './supabaseClient.js';
import { agregarAlCarrito } from './cart.js';

let todosLosProductos = [];
let categoriaActiva = 'todas';
let textoBusqueda = '';
let tasaActual = 50;
let mostrarBolivares = true;

function formatearUsd(monto) {
    return Number(monto).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

function formatearBs(montoUsd, tasa) {
    const totalBs = Number(montoUsd) * Number(tasa);
    return totalBs.toLocaleString('es-VE', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

export async function iniciarCatalogo(config) {
    tasaActual = Number(config?.tasa_bcv || 50);
    mostrarBolivares = config?.mostrar_bs !== false;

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
        grid.innerHTML = '<p class="text-sm col-span-full" style="color: var(--texto-secundario);">No se encontraron productos con ese filtro.</p>';
        return;
    }

    grid.innerHTML = filtrados.map(prod => {
        const badgeDestacado = prod.destacado
            ? `<span class="absolute top-2.5 left-2.5 z-10 px-2.5 py-1 rounded-full text-[11px] font-bold shadow-md text-zinc-950"
                     style="background-color: var(--color-primario);">★ Destacado</span>`
            : '';

        const imgHtml = prod.imagen_url
            ? `<div class="relative overflow-hidden rounded-xl mb-4">
                   ${badgeDestacado}
                   <img src="${prod.imagen_url}" alt="${prod.nombre}" class="product-img w-full h-44 object-cover">
               </div>`
            : `<div class="relative w-full h-44 rounded-xl mb-4 border flex items-center justify-center text-xs font-medium"
                    style="background-color: var(--bg-sutil); border-color: var(--borde-suave); color: var(--texto-secundario);">
                   ${badgeDestacado}
                   Sin imagen
               </div>`;

        const bsHtml = mostrarBolivares
            ? `<p class="text-xs" style="color: var(--texto-secundario);">Bs ${formatearBs(prod.precio_usd, tasaActual)}</p>`
            : '';

        return `
            <article class="product-card rounded-2xl p-4 flex flex-col justify-between">
                <div>
                    ${imgHtml}
                    <h3 class="font-bold text-base mb-1">${prod.nombre}</h3>
                    <p class="text-xs mb-4 line-clamp-2" style="color: var(--texto-secundario);">${prod.descripcion || ''}</p>
                </div>
                <div class="flex items-end justify-between gap-3 pt-3 border-t" style="border-color: var(--borde-suave);">
                    <div>
                        <span class="text-lg font-extrabold" style="color: var(--color-primario);">$${formatearUsd(prod.precio_usd)}</span>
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
}

function configurarEventos() {
    const inputBuscar = document.getElementById('search-input');
    if (inputBuscar) {
        inputBuscar.addEventListener('input', (e) => {
            textoBusqueda = e.target.value;
            renderProductos();
        });
    }

    const grid = document.getElementById('products-grid');
    if (grid) {
        grid.addEventListener('click', (e) => {
            const btn = e.target.closest('.btn-add-cart');
            if (!btn) return;
            const producto = todosLosProductos.find(p => p.id === btn.dataset.addId);
            if (producto) agregarAlCarrito(producto);
        });
    }
}