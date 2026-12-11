// js/cart.js
const STORAGE_KEY = 'mtech_catalogo_cart';

let carrito = [];
let configTienda = {
    nombre_negocio: 'Tienda',
    whatsapp: '584120000000',
    tasa_bcv: 50,
    mostrar_bs: true
};

function formatearUsd(monto) {
    return Number(monto).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

function formatearBs(montoUsd) {
    const totalBs = Number(montoUsd) * Number(configTienda.tasa_bcv || 50);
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

function renderCarrito() {
    const badge = document.getElementById('cart-count');
    const lista = document.getElementById('cart-items');
    const vacio = document.getElementById('cart-empty');
    const footer = document.getElementById('cart-footer');
    const elTotalUsd = document.getElementById('cart-total-usd');
    const elTotalBs = document.getElementById('cart-total-bs');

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

    let totalUsd = 0;
    lista.innerHTML = carrito.map(item => {
        const subtotal = item.precio_usd * item.cantidad;
        totalUsd += subtotal;

        return `
            <div class="p-3 rounded-xl border flex items-center justify-between gap-3"
                 style="background-color: var(--bg-principal); border-color: var(--borde-suave);">
                <div class="min-w-0 flex-1">
                    <p class="font-semibold text-sm truncate">${item.nombre}</p>
                    <p class="text-xs font-bold mt-0.5" style="color: var(--color-primario);">
                        $${formatearUsd(subtotal)}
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

    if (elTotalUsd) elTotalUsd.textContent = `$${formatearUsd(totalUsd)}`;
    if (elTotalBs) {
        elTotalBs.textContent = configTienda.mostrar_bs ? `Bs ${formatearBs(totalUsd)}` : '';
    }
}

function enviarPedidoWhatsApp(e) {
    e.preventDefault();
    if (carrito.length === 0) return;

    const nombre = document.getElementById('client-name')?.value.trim();
    const entrega = document.getElementById('delivery-type')?.value;
    const direccion = document.getElementById('delivery-address')?.value.trim();
    const pago = document.getElementById('payment-method')?.value;
    const notas = document.getElementById('order-notes')?.value.trim();

    if (!nombre) {
        mostrarToast('Escribe tu nombre para enviar el pedido');
        return;
    }

    if (entrega === 'Delivery' && !direccion) {
        mostrarToast('Indica la dirección para el delivery');
        return;
    }

    let totalUsd = 0;
    const lineasProductos = carrito.map(item => {
        const sub = item.precio_usd * item.cantidad;
        totalUsd += sub;
        return `• ${item.cantidad}x ${item.nombre} — $${formatearUsd(sub)}`;
    }).join('\n');

    let mensaje = `*NUEVO PEDIDO — ${configTienda.nombre_negocio}*\n\n`;
    mensaje += `*Cliente:* ${nombre}\n`;
    mensaje += `*Entrega:* ${entrega}`;
    if (entrega === 'Delivery') mensaje += ` (${direccion})`;
    mensaje += `\n*Método de pago:* ${pago}\n\n`;
    mensaje += `*Detalle del pedido:*\n${lineasProductos}\n\n`;
    mensaje += `*Total USD:* $${formatearUsd(totalUsd)}`;
    if (configTienda.mostrar_bs) {
        mensaje += `\n*Total Ref. Bs:* Bs ${formatearBs(totalUsd)}`;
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

    const selectEntrega = document.getElementById('delivery-type');
    const wrapDireccion = document.getElementById('delivery-address-wrap');
    selectEntrega?.addEventListener('change', (e) => {
        wrapDireccion?.classList.toggle('hidden', e.target.value !== 'Delivery');
    });

    // Delegación para botones + y - dentro del carrito
    document.getElementById('cart-items')?.addEventListener('click', (e) => {
        const btnMinus = e.target.closest('[data-qty-minus]');
        const btnPlus = e.target.closest('[data-qty-plus]');
        if (btnMinus) cambiarCantidad(btnMinus.dataset.qtyMinus, -1);
        if (btnPlus) cambiarCantidad(btnPlus.dataset.qtyPlus, 1);
    });
}