// js/theme.js
import { supabase } from './supabaseClient.js';

let mediaQueryOscuro = null;
let configActual = null;

function resolverEsOscuro(modoConfig) {
    if (modoConfig === 'dark' || modoConfig === true) return true;
    if (modoConfig === 'light' || modoConfig === false) return false;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function aplicarApariencia(config) {
    const root = document.documentElement;
    root.style.setProperty('--color-primario', config.color_primario || '#22C55E');
    root.style.setProperty('--color-secundario', config.color_secundario || '#0EA5E9');

    const modo = config.modo_tema || (config.tema_oscuro === false ? 'light' : 'auto');
    const esOscuro = resolverEsOscuro(modo);

    document.body.classList.toggle('tema-claro', !esOscuro);

    const logoOscuro = 'assets/brand/logo-mtech-dark.jpeg';
    const logoClaro = 'assets/brand/logo-mtech-light.jpeg';

    const logoMarcaAuto = esOscuro ? logoOscuro : logoClaro;
    const logoPrincipal = config.logo_url || logoMarcaAuto;

    document.title = `${config.nombre_negocio} | Catálogo Digital`;

    const elNombre = document.getElementById('store-name');
    const elLogo = document.getElementById('store-logo');
    const elLogoFooter = document.getElementById('footer-brand-logo');
    const elHorario = document.getElementById('store-schedule');
    const elDireccion = document.getElementById('store-address');
    const elTasa = document.getElementById('store-rate');

    if (elNombre) elNombre.textContent = config.nombre_negocio;
    if (elLogo) elLogo.src = logoPrincipal;
    if (elLogoFooter) elLogoFooter.src = logoMarcaAuto;
    if (elHorario) elHorario.textContent = config.horario || '';
    if (elDireccion) elDireccion.textContent = config.direccion || '';
    if (elTasa) {
        if (config.mostrar_bs) {
            const tasaFormateada = Number(config.tasa_bcv).toLocaleString('es-VE', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2
            });
            elTasa.textContent = `Tasa ref.: Bs ${tasaFormateada}`;
            elTasa.style.display = '';
        } else {
            elTasa.textContent = '';
            elTasa.style.display = 'none';
        }
    }
}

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

    configActual = data;
    aplicarApariencia(configActual);

    if (!mediaQueryOscuro && window.matchMedia) {
        mediaQueryOscuro = window.matchMedia('(prefers-color-scheme: dark)');
        mediaQueryOscuro.addEventListener('change', () => {
            if (configActual) {
                aplicarApariencia(configActual);
            }
        });
    }

    return configActual;
}