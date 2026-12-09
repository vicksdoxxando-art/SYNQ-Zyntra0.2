import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

/**
 * TEMA CLARO OBRIGATÓRIO
 * - remove qualquer classe `dark` do <html>
 * - sobrescreve qualquer tema salvo no localStorage para "light"
 * - vigia o <html> para que nada reative o modo escuro depois
 */
function forceLightTheme(): void {
  const root = document.documentElement;
  root.classList.remove('dark');
  root.classList.add('light');
  root.setAttribute('data-theme', 'light');
  root.style.colorScheme = 'light';

  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const key = localStorage.key(i);
      if (key && !key.startsWith('synq_v4_') && /theme|dark.?mode|color.?scheme/i.test(key)) {
        localStorage.setItem(key, 'light');
      }
    }
    localStorage.setItem('theme', 'light');
  } catch {
    /* localStorage indisponível (modo privado etc.) */
  }
}

forceLightTheme();

new MutationObserver(() => {
  if (document.documentElement.classList.contains('dark')) {
    document.documentElement.classList.remove('dark');
    document.documentElement.classList.add('light');
  }
}).observe(document.documentElement, {attributes: true, attributeFilter: ['class']});

createRoot(document.getElementById('root')!).render(<App />);
