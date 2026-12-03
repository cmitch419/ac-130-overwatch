import { AC130Simulator } from './simulator.js?v=0.5.3';

function boot() {
  try {
    window.__ac130 = new AC130Simulator();
  } catch (err) {
    console.error('AC-130 FLIR initialization error:', err);
  }
}

if (document.readyState === 'complete') {
  boot();
} else {
  window.addEventListener('load', boot);
}
