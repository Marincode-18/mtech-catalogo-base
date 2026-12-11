// js/theme.js
import { supabase } from './supabaseClient.js';

export async function cargarConfiguracionMarca() {
    const { data, error } = await supabase
        .from('configuracion')
        .select('*')
        .eq('id', 1)
        .single();

    if (error) {
        console.error('Error cargando configuración:', error.message);
        return null;
    }

    // 1. Inyectar colores dinámicos del cliente en CSS
    const root = document.documentElement;
    root.style.setProperty('--color-primario', data.color_primario || '#22C55E');
    root.style.setProperty('--color-secundario', data.color_secundario || '#0EA5E9');

    // 2. Alternar tema oscuro/claro y el logo correspondiente
    const esOscuro = data.tema_oscuro !== false;
    document.body.classList.toggle('tema-claro', !esOscuro);

    const logoDefault = esOscuro
        ? 'assets/brand/logo-mtech-dark.jpeg'
        : 'assets/brand/logo-mtech-light.jpeg';

    const logoUrl = data.logo_url || logoDefault;

    // 3. Actualizar elementos visuales en el DOM si existen
    document.title = `${data.nombre_negocio} | Catálogo Digital`;

    const elNombre = document.getElementById('store-name');
    const elLogo = document.getElementById('store-logo');
    const elHorario = document.getElementById('store-schedule');
    const elDireccion = document.getElementById('store-address');
    const elTasa = document.getElementById('store-rate');

    if (elNombre) elNombre.textContent = data.nombre_negocio;
    if (elLogo) elLogo.src = logoUrl;
    if (elHorario) elHorario.textContent = data.horario || '';
    if (elDireccion) elDireccion.textContent = data.direccion || '';
    if (elTasa && data.mostrar_bs) {
        const tasaFormateada = Number(data.tasa_bcv).toLocaleString('es-VE', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        });
        elTasa.textContent = `Tasa ref.: Bs ${tasaFormateada}`;
    }

    return data;
}