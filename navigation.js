'use strict';
(() => {
  const button = document.getElementById('menu');
  const nav = document.getElementById('nav');
  function menu(open) {
    nav.classList.toggle('open', open);
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-label', open ? '메뉴 닫기' : '메뉴 열기');
  }
  button.onclick = () => menu(!nav.classList.contains('open'));
  document.addEventListener('click', event => {
    if (!button.contains(event.target)) menu(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') menu(false);
  });
})();
