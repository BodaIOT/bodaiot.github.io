'use strict';
// Меню разделов: одни и те же пункты сбоку на горизонтальном экране и в выезжающей слева панели на вертикальном.
//
//   const menu = Calc.ui.menu(el, { go });     go(раздел); menu.mark(раздел) — отметить открытый
//   Calc.ui.menu.panel({ go, current })        вид для Calc.ui.sheet
//
// Внизу меню номер версии приложения, VERSION. Он же в package.json.
// Пункты — настоящие ссылки (#prices): открываются в новой вкладке, их можно скопировать. Сами разделы в route.js.
(function () {
  const VERSION = '1.3.0';
  const { icons, sections, addressOf } = Calc.ui;

  function menu(el, { go }) {
    const links = sections.map((section) => {
      const { id } = section, a = document.createElement('a');
      a.className = 'menu-item';
      a.href = addressOf(id);
      Calc.ui.tooltip.add(a, () => Calc.ui.tips.of(`chrome.${id}`), { side: 'right' }); // в узкой полосе подписей нет
      a.draggable = false;
      a.innerHTML = `<span class="menu-icon">${icons.sign(id)}</span><span class="menu-text"></span>`;
      a.lastChild.textContent = section.title;
      a.addEventListener('click', (e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; // новая вкладка или окно
        e.preventDefault();
        go(id);
      });
      el.append(a);
      return a;
    });
    const version = document.createElement('div');
    version.className = 'menu-version';
    version.textContent = `v${VERSION}`;
    el.append(version);
    return {
      words() { sections.forEach(({ title }, i) => { links[i].lastChild.textContent = title; }); }, // сменился язык
      mark(section) {
        sections.forEach(({ id }, i) => { if (id === section) links[i].setAttribute('aria-current', 'page'); else links[i].removeAttribute('aria-current'); });
      },
    };
  }

  menu.panel = ({ go, current }) => ({
    get title() { return Calc.i18n.t('app.menu'); },
    side: 'left',
    fill({ body }) {
      const nav = document.createElement('nav');
      nav.className = 'menu-list';
      nav.setAttribute('aria-label', Calc.i18n.t('app.menu'));
      body.append(nav);
      menu(nav, { go }).mark(current());
    },
  });

  Calc.ui.menu = menu;
})();
