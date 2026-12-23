// UI/AI Editor — оболочка над живой HTML-страницей в iframe.
// В «Просмотре» страница работает как в браузере; в «Редактировании» поверх неё — оверлей
// с выделением (в т.ч. групповым), перетаскиванием, ручками, направляющими и свойствами.
// Правки идут прямо в DOM страницы.
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (v) => Math.round(v * 100) / 100;
  const GRID = 8, SNAP_PX = 6;
  const ZOOM_MIN = 0.1, ZOOM_MAX = 4;
  const ZOOM_STEPS = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
  const SHADOW_CSS = '0 18px 40px -18px rgba(27,25,23,.30), 0 2px 6px rgba(27,25,23,.06)';

  // ======================= язык интерфейса (ru/en) =======================
  // Выбор хранится в localStorage (live_ui_lang). В разметке index.html тексты на русском;
  // для англ. режима статичные тексты и атрибуты заменяются по словарям EN_TEXT / EN_ATTR
  // (ключ — русский текст из разметки), а динамические строки в app.js идут через L('рус','eng').
  const LANG_KEY = 'live_ui_lang';
  let lang = 'ru';
  try { const l = localStorage.getItem(LANG_KEY); if (l === 'en' || l === 'ru') lang = l; } catch {}
  const L = (ru, en) => (lang === 'en' && en != null ? en : ru);
  const EN_TITLE = 'UI/AI Editor — live page editing';
  const EN_HTML = {
    empty: '<div class="empty-ico">🌐</div>' +
      '<h2>Live page, not a replica</h2>' +
      '<p>Click <b>Open…</b> and choose an <b>.html</b> file — it opens in the window like in a browser, with all its scripts and styles.</p>' +
      '<p>In the <b>Edit</b> tab you can select elements, move them, change their size, text, colors, and font — edits go straight into the page, so it always looks exactly as in a browser.</p>' +
      '<p>Choose a <b>.md</b> file to open the Markdown editor: source on the left, live preview on the right.</p>',
  };
  const EN_TEXT = {
    'Открыть…': 'Open…',
    'Компьютер': 'Computer',
    'Телефон': 'Phone',
    'Просмотр': 'View',
    'Редактирование': 'Edit',
    'Страница не открыта': 'No page open',
    'Автовыравнивание': 'Auto-align',
    'Выровнять': 'Align',
    'Комментарий': 'Comment',
    '＋ Элемент': '＋ Element',
    'Свойства': 'Properties',
    'Сохранить': 'Save',
    'В оригинал': 'To original',
    'Записать правки из черновика в исходный файл; рядом останется резервная копия .bak': 'Write the draft changes into the source file; a .bak backup will stay next to it',
    'Скачать HTML': 'Download HTML',
    'Файл .edited.html с внесёнными правками': '.edited.html file with your changes',
    'Скачать JSON': 'Download JSON',
    'Путь, страница и её HTML — файл .live.json': 'Path, page, and its HTML — a .live.json file',
    'Сбросить все правки': 'Reset all edits',
    'Удалить черновик и вернуть страницу из оригинала': 'Delete the draft and restore the page from the original',
    'Цвет интерфейса': 'Interface color',
    'Синий': 'Blue',
    'Добавить': 'Add',
    'Слои': 'Layers',
    'выделить все': 'select all',
    'Открой страницу — здесь появится дерево её элементов.': 'Open a page — its element tree will appear here.',
    'Продолжить с черновиком': 'Continue with draft',
    'Открыть оригинал': 'Open original',
    'По размеру': 'Fit',
    'Дублировать': 'Duplicate',
    'На передний план': 'Bring to front',
    'На задний план': 'Send to back',
    'Удалить': 'Delete',
    'Исходник': 'Source',
    'Предпросмотр': 'Preview',
    'обновляется по мере ввода': 'updates as you type',
    'Открыть HTML-страницу или Markdown': 'Open an HTML page or Markdown',
    'Перейти': 'Go',
    'Последние': 'Recent',
    'Загрузка…': 'Loading…',
    'Файлы': 'Files',
    'Выбери HTML- или MD-файл слева — здесь появится его миниатюра.': 'Select an HTML or MD file on the left — its thumbnail will appear here.',
    'Выбери файл в списке': 'Select a file from the list',
    'Открыть': 'Open',
    'Комментарий к выбранному': 'Comment on selection',
    'Отмена': 'Cancel',
    'Добавить замечание': 'Add comment',
    'Ctrl+Enter — добавить, Esc — отмена. Замечание попадёт в список «Замечания» справа; когда накопишь несколько — отправь агенту одной кнопкой.': 'Ctrl+Enter — add, Esc — cancel. The comment goes to the “Comments” list on the right; once you have several, send them to the agent with one button.',
    'Есть несохранённые в оригинал правки': 'There are changes not saved to the original',
    'Открыть без сохранения': 'Open without saving',
    'Сохранить в оригинал и открыть': 'Save to original and open',
    '«Сохранить в оригинал и открыть» запишет правки в текущий файл (рядом один раз создастся резервная копия .bak) и затем откроет выбранный файл. «Открыть без сохранения» откроет оригинал с диска — несохранённые правки пропадут. Esc — отмена.': '“Save to original and open” writes the changes to the current file (a .bak backup is created next to it once) and then opens the selected file. “Open without saving” opens the original from disk — unsaved changes will be lost. Esc — cancel.',
    'Версии файла': 'File versions',
    'Снимки сохраняются при открытии файла, при сохранении в оригинал, при автосохранении черновика (не чаще раза в минуту) и перед удалением черновика; хранятся 10 последних версий. «Вернуть» загружает версию в черновик (для Markdown — в поле исходника), оригинал изменится только кнопкой «Сохранить → В оригинал».': 'Snapshots are saved when a file is opened, when saving to the original, when the draft is autosaved (at most once a minute), and before the draft is deleted; the last 10 versions are kept. “Restore” loads a version into the draft (for Markdown — into the source field); the original changes only via “Save → To original”.',
  };
  const EN_ATTR = {
    'Открыть HTML- или MD-файл с компьютера': 'Open an HTML or MD file from your computer',
    'Устройство': 'Device',
    'Страница шириной от 1280 px (как окно браузера)': 'Page width from 1280 px (like a browser window)',
    'Страница шириной 390 px (как на телефоне)': 'Page width 390 px (like on a phone)',
    'Режим': 'Mode',
    'Страница работает как в обычном браузере': 'The page works like in a regular browser',
    'Двигать и править элементы прямо на странице': 'Move and edit elements right on the page',
    'Отменить (Ctrl+Z)': 'Undo (Ctrl+Z)',
    'Вернуть (Ctrl+Y или Ctrl+Shift+Z)': 'Redo (Ctrl+Y or Ctrl+Shift+Z)',
    'Сбросить все правки — вернуть страницу как в оригинале': 'Reset all edits — return the page to the original',
    'Версии файла — история открытий, черновика и сохранений': 'File versions — history of opens, drafts, and saves',
    'Версии файла': 'File versions',
    'Автовыравнивание — выровнять сразу: выбранные элементы или всю страницу. Shift+клик — Автовыравнивание агентом (планируется в следующих релизах)': 'Auto-align — align right away: selected elements or the whole page. Shift+click — Agent auto-align (planned for future releases)',
    'Добавить замечание к выбранным элементам — потом все замечания можно отправить агенту одной кнопкой': 'Add a comment to the selected elements — then all comments can be sent to the agent with one button',
    'Правки автоматически сохраняются в черновик; оригинал файла меняется только кнопкой «Сохранить → В оригинал»': 'Changes are autosaved to a draft; the original file changes only via “Save → To original”',
    'Добавить элемент': 'Add element',
    'Свойства': 'Properties',
    'Сохранить: в оригинал (с резервной копией .bak) или скачать HTML / JSON': 'Save: to original (with a .bak backup) or download HTML / JSON',
    'Сохранить': 'Save',
    'Цвет интерфейса — выбрать основной цвет оформления': 'Interface color — choose the main accent color',
    'Цвет интерфейса': 'Interface color',
    'Зелёный': 'Green',
    'Синий': 'Blue',
    'Фиолетовый': 'Purple',
    'Красный': 'Red',
    'Оранжевый': 'Orange',
    'Пояснение': 'Explanation',
    'Закрыть': 'Close',
    'Выделить все видимые блоки верхнего уровня (Ctrl+A). Рамка ПКМ выделяет и вложенные элементы': 'Select all visible top-level blocks (Ctrl+A). Right-button marquee also selects nested elements',
    'Оставить черновик открытым и продолжить работу': 'Keep the draft open and continue working',
    'Удалить черновик и открыть оригинал с диска; копия черновика останется в журнале версий': 'Delete the draft and open the original from disk; a draft copy will remain in the version history',
    'Открытая страница': 'Opened page',
    'Масштаб': 'Zoom',
    'Уменьшить масштаб': 'Zoom out',
    'Масштаб, %': 'Zoom, %',
    'Масштаб, % — впиши число от 10 до 400 и нажми Enter': 'Zoom, % — type a number from 10 to 400 and press Enter',
    'Увеличить масштаб': 'Zoom in',
    'Вписать страницу целиком в окно': 'Fit the whole page into the window',
    'Действия с выбранным': 'Actions with selection',
    'Создать копию выбранного (Ctrl+D)': 'Duplicate the selection (Ctrl+D)',
    'Поднять выбранное на передний план': 'Bring the selection to front',
    'Опустить выбранное на задний план': 'Send the selection to back',
    'Удалить выбранное (Delete)': 'Delete the selection (Delete)',
    'Форматирование': 'Formatting',
    'Жирный (**текст**)': 'Bold (**text**)',
    'Курсив (*текст*)': 'Italic (*text*)',
    'Заголовок (## )': 'Heading (## )',
    'Список (- )': 'List (- )',
    'Ссылка ([текст](адрес))': 'Link ([text](url))',
    'Код (`текст`)': 'Code (`text`)',
    'Таблица': 'Table',
    'Исходник Markdown': 'Markdown source',
    'Изменить ширину колонок': 'Resize columns',
    'Потяните влево-вправо, чтобы изменить ширину колонок (двойной клик — вернуть 42 / 58)': 'Drag left-right to resize the columns (double-click — restore 42 / 58)',
    'Открыть HTML- или MD-файл': 'Open an HTML or MD file',
    'Закрыть (Esc)': 'Close (Esc)',
    'Путь к папке или файлу…': 'Path to a folder or file…',
    'Последние файлы': 'Recent files',
    'Свернуть последние файлы': 'Collapse recent files',
    'Файлы': 'Files',
    'Показать предпросмотр': 'Show preview',
    'Новое замечание': 'New comment',
    'Что поправить? Например: «сделай заголовок короче» или «выровняй кнопку по центру карточки»': 'What to fix? For example: “make the heading shorter” or “center the button in the card”',
    'Язык интерфейса: русский / English': 'Interface language: English / Русский',
  };
  const staticTextNodes = [], staticAttrNodes = [], staticHtmlBlocks = [];
  let staticScanned = false, staticTitleRu = '';
  function scanStaticI18n() {
    if (staticScanned) return;
    staticScanned = true;
    staticTitleRu = document.title || '';
    const root = document.getElementById('app');
    if (!root) return;
    const walk = (el) => {
      if (el.hasAttribute && el.hasAttribute('data-i18n-html')) {
        staticHtmlBlocks.push({ el, key: el.getAttribute('data-i18n-html'), ru: el.innerHTML });
        return;
      }
      if (el.hasAttribute) {
        for (const attr of ['title', 'aria-label', 'placeholder']) {
          if (!el.hasAttribute(attr)) continue;
          const v = el.getAttribute(attr);
          if (v && /[А-Яа-яЁё]/.test(v)) staticAttrNodes.push({ el, attr, ru: v });
        }
      }
      for (const n of el.childNodes) {
        if (n.nodeType === 3) {
          const raw = n.nodeValue || '';
          const key = raw.trim().replace(/\s+/g, ' ');
          if (!key || !/[А-Яа-яЁё]/.test(key)) continue;
          const m = raw.match(/^(\s*)([\s\S]*?)(\s*)$/);
          staticTextNodes.push({ node: n, lead: m ? m[1] : '', inner: m ? m[2] : raw, trail: m ? m[3] : '', key });
        } else if (n.nodeType === 1 && n.tagName !== 'SCRIPT' && n.tagName !== 'STYLE') {
          walk(n);
        }
      }
    };
    walk(root);
  }
  function applyStaticLang() {
    scanStaticI18n();
    const en = lang === 'en';
    document.documentElement.lang = en ? 'en' : 'ru';
    document.title = en ? EN_TITLE : staticTitleRu;
    for (const it of staticTextNodes) {
      const val = en && EN_TEXT[it.key] != null ? EN_TEXT[it.key] : it.inner;
      it.node.nodeValue = it.lead + val + it.trail;
    }
    for (const it of staticAttrNodes) it.el.setAttribute(it.attr, en && EN_ATTR[it.ru] != null ? EN_ATTR[it.ru] : it.ru);
    for (const it of staticHtmlBlocks) it.el.innerHTML = en && EN_HTML[it.key] != null ? EN_HTML[it.key] : it.ru;
  }
  function langBtnState(btn) {
    if (!btn) return;
    const en = lang === 'en';
    const code = btn.querySelector('#langCode');
    // на кнопке — язык, на который переключится интерфейс (русский → «EN», английский → «RU»)
    if (code) code.textContent = en ? 'RU' : 'EN';
    const tip = L('Язык интерфейса: русский (нажми, чтобы переключить на English)', 'Interface language: English (click to switch to Русский)');
    btn.title = tip;
    btn.setAttribute('aria-label', tip);
  }

  const SKIP_TAGS = new Set(['HTML', 'BODY', 'HEAD', 'SCRIPT', 'STYLE', 'LINK', 'META', 'NOSCRIPT', 'TITLE', 'BASE', 'TEMPLATE', 'BR', 'WBR', 'IFRAME', 'OBJECT', 'EMBED', 'CANVAS', 'VIDEO', 'AUDIO', 'SOURCE', 'TRACK', 'MAP', 'AREA', 'PARAM', 'COL', 'COLGROUP', 'OPTION', 'OPTGROUP']);
  const MULTILINE = new Set(['P', 'DIV', 'LI', 'UL', 'OL', 'TD', 'TH', 'TR', 'BLOCKQUOTE', 'PRE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'ARTICLE', 'SECTION', 'HEADER', 'FOOTER', 'MAIN', 'NAV', 'TEXTAREA']);

  // палитра «Добавить»: в страницу вставляется настоящий HTML-элемент
  const PALETTE = [
    { type: 'heading', label: 'Заголовок', labelEn: 'Heading', glyph: 'H', color: '#7C3AED', w: 340, h: 44 },
    { type: 'text', label: 'Текст', labelEn: 'Text', glyph: 'T', color: '#475569', w: 300, h: 46 },
    { type: 'button', label: 'Кнопка', labelEn: 'Button', glyph: 'B', color: '#2563EB', w: 130, h: 40 },
    { type: 'input', label: 'Поле ввода', labelEn: 'Input field', glyph: 'I', color: '#0891B2', w: 240, h: 40 },
    { type: 'checkbox', label: 'Чекбокс', labelEn: 'Checkbox', glyph: '✓', color: '#059669', w: 150, h: 24 },
    { type: 'select', label: 'Список', labelEn: 'Drop-down', glyph: '▾', color: '#D97706', w: 240, h: 40 },
    { type: 'image', label: 'Картинка', labelEn: 'Image', glyph: '▣', color: '#DB2777', w: 280, h: 180 },
    { type: 'block', label: 'Блок (div)', labelEn: 'Block (div)', glyph: '▢', color: '#64748B', w: 260, h: 140 },
    { type: 'divider', label: 'Линия', labelEn: 'Divider', glyph: '—', color: '#94A3B8', w: 260, h: 2 },
  ];
  const EYE_ON = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M2 8s2.2-4 6-4 6 4 6 4-2.2 4-6 4-6-4-6-4z" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="8" cy="8" r="1.7" fill="currentColor"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M2 8s2.2-4 6-4 6 4 6 4-2.2 4-6 4-6-4-6-4z" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M3 13L13 3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
  const LAYER_SKIP = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'NOSCRIPT', 'TEMPLATE', 'BASE', 'TITLE', 'HEAD']);

  // ======================= пояснения «i» =======================
  const HELP = {
    add: 'Отсюда на страницу добавляются новые элементы. Нажми на нужный — он появится по центру видимой области, и его можно будет двигать мышкой.',
    layers: 'Слои — дерево всех элементов страницы. ▸ и ▾ — свернуть или раскрыть вложенные элементы, глаз — скрыть или показать, ▲ и ▼ — поднять или опустить среди соседних, ✕ — удалить. Shift+клик или Ctrl+клик — выбрать несколько.',
    selectAll: 'Выделить все видимые блоки верхнего уровня (дочерние элементы body). Потом их можно двигать, выравнивать и дублировать вместе.',
    props: 'Здесь настраивается выбранное: что в нём написано, какого оно размера, цвета и где стоит. Выбери элемент на странице или в списке слоёв слева — появятся его настройки.',
    zoom: 'Масштаб — насколько крупно показана страница: сколько процентов от настоящего размера. Меняй кнопками − и +, впиши число процентов в окошко и нажми Enter или зажми Alt и крути колесико мыши над страницей. «По размеру» — снова вписать страницу в окно. Когда страница увеличена, зажми Ctrl и тяни мышкой (Ctrl+ЛКМ) — холст поедет за курсором: влево-вправо сцена, а вверх-вниз — сама страница. Переключение «Компьютер/Телефон» сбрасывает масштаб.',
    actDup: 'Дублировать — сделать точную копию выбранного (одного или нескольких) и поставить её чуть ниже и правее.',
    actFront: 'На передний план — поднять выбранное в конец списка соседних элементов, чтобы оно перекрывало их.',
    actBack: 'На задний план — опустить выбранное в начало списка соседних элементов, под остальные.',
    actDel: 'Удалить — убрать выбранное со страницы. Если ошибся, нажми Ctrl+Z (или стрелку отмены вверху).',
    content: 'Что находится внутри элемента: текст, подсказка или подпись.',
    textSec: 'Как выглядят буквы внутри элемента: размер, толщина, выравнивание и цвет.',
    bgSec: 'Фон элемента: заливка, скругление углов, рамка и тень.',
    pos: 'Где элемент стоит на странице и какого он размера. Всё в пикселях.',
    alignSel: 'Подравнять выбранные элементы друг под друга: по левому краю, по центру, по правому краю, по верху, по центру по вертикали или по низу. Ровняется по общему краю всей группы.',
    dist: 'Равные промежутки — одинаковые расстояния между выбранными элементами. Нужно выбрать 3 элемента или больше: они встанут в ряд или в столбец с одинаковыми зазорами.',
    fText: 'Текст, который видно на странице. Можно писать здесь или дважды щёлкнуть по нему на странице.',
    fontSize: 'font-size — размер букв в пикселях. Чем больше число, тем крупнее текст.',
    fontWeight: 'font-weight — толщина букв. 400 — обычный, 500–600 — чуть жирнее, 700–800 — жирный.',
    textAlign: 'Как текст расположен внутри элемента. Верхний ряд кнопок — по горизонтали: слева, по центру, справа. Нижний ряд — по вертикали: сверху, по центру, снизу; сдвиг по вертикали виден, когда у элемента есть запас по высоте (увеличь В в разделе «Положение и размер»).',
    colorText: 'Цвет букв. Можно выбрать пипеткой или вписать код цвета, например #1B1917.',
    fill: 'Заливка — цвет фона внутри элемента. Нажми ∅, чтобы убрать заливку совсем (будет прозрачно).',
    radius: 'Скругление — насколько скруглены углы, в пикселях. 0 — углы прямые, чем больше число, тем круглее.',
    borderW: 'Толщина рамки вокруг элемента, в пикселях. 0 — рамки нет.',
    borderColor: 'Цвет рамки вокруг элемента.',
    shadow: 'Тень — мягкое тёмное пятно под элементом. С ней элемент будто приподнят над фоном.',
    x: 'X — расстояние от левого края страницы до элемента, в пикселях.',
    y: 'Y — расстояние от верхнего края страницы до элемента, в пикселях.',
    w: 'Ш — ширина элемента в пикселях.',
    h: 'В — высота элемента в пикселях.',
    opacity: 'Прозрачность: 1 — элемент полностью виден, 0 — совсем прозрачный.',
    reset: 'Вернуть элементу исходный вид: убрать все правки, сделанные в редакторе (стили, текст, размеры, атрибуты).',
    comments: 'Замечания — что поправить в выбранных элементах. Они копятся здесь, а потом одной кнопкой уходят агенту. Элементы с замечаниями обведены оранжевым пунктиром на странице.',
    fChecked: 'Отмечен — стоит ли галочка в этом поле-флажке. В «Просмотре» её можно переключать мышкой.',
    placeholder: 'Подсказка — бледный текст внутри поля. Виден, пока пользователь ничего не ввёл.',
    fValue: 'Какой пункт списка показать выбранным. Должен совпадать с одним из вариантов.',
    fOptions: 'Все пункты выпадающего списка. Пиши каждый с новой строки.',
    imgAlt: 'Подпись (alt) — текст, который показывается, если картинка не загрузилась, и который читают программы для незрячих.',
    imgSrc: 'Ссылка на картинку: адрес в интернете (https://…) или сам файл картинки (data:image/…). Пусто — картинка без источника.',
    pal_heading: 'Заголовок — крупный жирный текст для названия страницы или раздела.',
    pal_heading: 'Заголовок — крупный жирный текст для названия страницы или раздела.',
    pal_text: 'Текст — обычный абзац или подпись.',
    pal_button: 'Кнопка — то, на что нажимают.',
    pal_input: 'Поле ввода — место, куда пользователь печатает текст.',
    pal_checkbox: 'Чекбокс — галочка с подписью.',
    pal_select: 'Список — выпадающий список, из которого выбирают один вариант.',
    pal_image: 'Картинка — заглушка для фото или рисунка с подписью.',
    pal_block: 'Блок (div) — прямоугольная подложка: карточка, плашка или фон для других элементов.',
    pal_divider: 'Линия — тонкий разделитель между частями страницы.',
  };
  const HELP_EN = {
    add: 'New elements are added to the page from here. Click one — it will appear in the center of the visible area, and you can move it with the mouse.',
    layers: 'Layers — the tree of all page elements. ▸ and ▾ collapse or expand nested elements, the eye hides or shows, ▲ and ▼ move up or down among siblings, ✕ deletes. Shift+click or Ctrl+click selects several.',
    selectAll: 'Select all visible top-level blocks (children of body). Then you can move, align, and duplicate them together.',
    props: 'Here you adjust the selected element: what it says, its size, colors, and position. Select an element on the page or in the layers list on the left — its settings will appear.',
    zoom: 'Zoom — how large the page is shown: the percentage of its real size. Use the − and + buttons, type a percentage into the box and press Enter, or hold Alt and scroll the mouse wheel over the page. “Fit” fits the page into the window again. When the page is enlarged, hold Ctrl and drag with the mouse (Ctrl+LMB) — the canvas follows the cursor: left-right moves the scene, up-down scrolls the page itself. Switching Computer/Phone resets the zoom.',
    actDup: 'Duplicate — make an exact copy of the selected element(s) and place it slightly below and to the right.',
    actFront: 'Bring to front — move the selected element to the end of its siblings so it overlaps them.',
    actBack: 'Send to back — move the selected element to the start of its siblings, under the others.',
    actDel: 'Delete — remove the selected element from the page. If you made a mistake, press Ctrl+Z (or the undo arrow at the top).',
    content: 'What is inside the element: text, placeholder, or caption.',
    textSec: 'How the letters inside the element look: size, weight, alignment, and color.',
    bgSec: 'Element background: fill, corner radius, border, and shadow.',
    pos: 'Where the element is on the page and its size. All in pixels.',
    alignSel: 'Align the selected elements with each other: left, center, right, top, middle, or bottom. Alignment uses the common edge of the whole group.',
    dist: 'Equal spacing — the same distance between the selected elements. Select 3 or more elements: they will line up in a row or a column with equal gaps.',
    fText: 'The text visible on the page. You can edit it here or double-click the element on the page.',
    fontSize: 'font-size — letter size in pixels. The bigger the number, the larger the text.',
    fontWeight: 'font-weight — letter thickness. 400 is regular, 500–600 is slightly bolder, 700–800 is bold.',
    textAlign: 'How text is positioned inside the element. The top row aligns horizontally: left, center, right. The bottom row aligns vertically: top, middle, bottom; vertical alignment is visible when the element has spare height (increase H in the “Position and size” section).',
    colorText: 'Text color. Pick it with the eyedropper or type a color code, e.g. #1B1917.',
    fill: 'Fill — the background color inside the element. Click ∅ to remove the fill completely (transparent).',
    radius: 'Corner radius — how rounded the corners are, in pixels. 0 means square corners; the bigger the number, the rounder.',
    borderW: 'Border width around the element, in pixels. 0 means no border.',
    borderColor: 'Color of the border around the element.',
    shadow: 'Shadow — a soft dark spot under the element. It makes the element look raised above the background.',
    x: 'X — distance from the left edge of the page to the element, in pixels.',
    y: 'Y — distance from the top edge of the page to the element, in pixels.',
    w: 'W — element width in pixels.',
    h: 'H — element height in pixels.',
    opacity: 'Opacity: 1 — the element is fully visible, 0 — completely transparent.',
    reset: 'Restore the element’s original look: remove all edits made in the editor (styles, text, sizes, attributes).',
    comments: 'Comments — what to fix in the selected elements. They are collected here and then sent to the agent with one button. Elements with comments are outlined with an orange dashed line on the page.',
    fChecked: 'Checked — whether the checkbox is ticked. In View mode you can toggle it with the mouse.',
    placeholder: 'Placeholder — faint text inside the field. It is visible until the user types something.',
    fValue: 'Which list option is shown as selected. It must match one of the options.',
    fOptions: 'All options of the drop-down list. Put each on a new line.',
    imgAlt: 'Alt text — shown if the image fails to load and read by screen readers.',
    imgSrc: 'Image link: an internet address (https://…) or the image file itself (data:image/…). Empty means an image without a source.',
    pal_heading: 'Heading — large bold text for a page or section title.',
    pal_text: 'Text — a regular paragraph or caption.',
    pal_button: 'Button — something you click.',
    pal_input: 'Input field — a place where the user types text.',
    pal_checkbox: 'Checkbox — a tick with a label.',
    pal_select: 'Drop-down list — a list to pick one option from.',
    pal_image: 'Image — a placeholder for a photo or drawing with a caption.',
    pal_block: 'Block (div) — a rectangular base: a card, plate, or background for other elements.',
    pal_divider: 'Divider — a thin separator between parts of the page.',
  };
  function info(key) {
    return '<span class="info" data-info="' + key + '" role="button" tabindex="0" aria-label="' + L('Пояснение', 'Explanation') + '">i</span>';
  }

  // DOM
  const frame = $('#frame'), overlay = $('#overlay'), frameWrap = $('#frameWrap'), stage = $('#stage'), stageScroll = $('#stageScroll');
  const selBox = $('#selBox'), selTag = $('#selTag'), hoverBox = $('#hoverBox'), multiBox = $('#multiBox'), multiTag = $('#multiTag'), ovExtra = $('#ovExtra');
  const propsEl = $('#props');
  const btnOpen = $('#btnOpen'), btnUndo = $('#btnUndo'), btnRedo = $('#btnRedo'), btnResetAll = $('#btnResetAll'), btnResetMenu = $('#btnResetMenu'), btnSaveOrig = $('#btnSaveOrig'), btnExport = $('#btnExport'), btnVersions = $('#btnVersions'), modeSeg = $('#modeSeg'), deviceSeg = $('#deviceSeg');
  const btnSave = $('#btnSave'), saveWrap = $('#saveWrap'), saveMenu = $('#saveMenu');
  const btnPalette = $('#btnPalette'), palWrap = $('#palWrap'), palPop = $('#palPop'), btnLang = $('#btnLang');
  const fnameEl = $('#fname'), emptyEl = $('#empty');
  const fmodal = $('#fmodal'), fmPath = $('#fmPath'), fmPlaces = $('#fmPlaces'), fmList = $('#fmList'), fmHint = $('#fmHint'), fmOpen = $('#fmOpen');
  const fmPrevToggle = $('#fmPrevToggle'), fmBody = $('#fmBody'), fmFilesPath = $('#fmFilesPath'), fmFilesPathText = $('#fmFilesPathText');
  const fmRecent = $('#fmRecent'), fmRecentList = $('#fmRecentList'), fmRecentToggle = $('#fmRecentToggle');
  const restoreBar = $('#restoreBar'), restoreText = $('#restoreText'), restoreKeep = $('#restoreKeep'), restoreOrig = $('#restoreOrig');
  const vmodal = $('#vmodal'), vmodalClose = $('#vmodalClose'), vmodalFile = $('#vmodalFile'), vlist = $('#vlist');
  const fpvInfo = $('#fpvInfo'), fpvStage = $('#fpvStage');
  const paletteEl = $('#palette'), layersEl = $('#layers'), layerCountEl = $('#layerCount'), actbarEl = $('#actbar'), btnSelectAll = $('#btnSelectAll');
  const zoombar = $('#zoombar'), zoomIn = $('#zoomIn'), zoomOut = $('#zoomOut'), zoomFit = $('#zoomFit'), zoomVal = $('#zoomVal');
  const infopop = $('#infopop'), toastEl = $('#toast');
  const btnExportJson = $('#btnExportJson'), btnPolish = $('#btnPolish'), btnComment = $('#btnComment'), statusEl = $('#status'), statusTextEl = $('#statusText');
  const cmtsEl = $('#cmts'), cmodal = $('#cmodal'), cmodalTarget = $('#cmodalTarget'), cmodalText = $('#cmodalText');
  const umodal = $('#umodal'), umodalText = $('#umodalText'), umodalFile = $('#umodalFile'), umodalCancel = $('#umodalCancel'), umodalDiscard = $('#umodalDiscard'), umodalSave = $('#umodalSave');
  const leftPanel = $('#leftPanel'), rightPanel = $('#panel'), selbar = $('#selbar');
  const btnAddMobile = $('#btnAddMobile'), btnPropsMobile = $('#btnPropsMobile');
  // режим Markdown
  const mdStage = $('#mdStage'), mdSrc = $('#mdSrc'), mdOut = $('#mdOut'), mdPrev = $('#mdPrev'), mdSplit = $('#mdSplit'), prevHint = $('#prevHint');
  const mdSrcPane = $('.mdstage .srcpane');
  const saveOrigDesc = $('#saveOrigDesc'), saveExportTitle = $('#saveExportTitle'), saveExportDesc = $('#saveExportDesc');

  // состояние
  let frameDoc = null, frameWin = null, pageInfo = null, boundDoc = null;
  let mode = 'view';            // view | edit
  let device = 'desktop';       // desktop (ширина ≥1280) | mobile (390)
  let selection = new Set();    // выбранные элементы страницы
  let drag = null;              // { kind:'move'|'resize'|'pan'|'marquee'|'none', ... }
  let editingText = null;       // { el, before }
  let tickRaf = 0;
  let geom = new WeakMap();     // el -> базовая геометрия на момент первого касания
  let orig = new WeakMap();     // el -> { style, html } как было до наших правок
  let hiddenPrev = new WeakMap(); // el -> прежний inline display (до скрытия «глазом»)
  let history = [], future = [];
  let clipboard = null;         // скопированные элементы (отсоединённые клоны)
  let scale = 1;                // масштаб страницы в сцене
  let zoomMode = 'fit';         // 'fit' — по размеру окна, 'manual' — масштаб задан пользователем
  let zoomValue = 1;            // ручной масштаб (1 = 100%)
  let expanded = new Set();     // раскрытые узлы дерева слоёв
  let layerEls = [];            // индекс строки слоёв -> элемент страницы
  let extraSig = '';            // сигнатура отрисованной доп. графики оверлея
  let toastTimer = 0;
  let infoPop = null, infoAnchor = null;
  // синхронизация: страница, окна, агент, замечания
  let page = null;              // { id, path, name, url, rev, saved }
  // Markdown-режим (.md): исходник + живой предпросмотр, без DOM-правок страницы
  let docKind = 'html';         // 'html' | 'md' — какой тип файла открыт
  let mdMode = 'edit';          // 'edit' | 'view' — режим для .md
  let mdDirty = false;          // в .md есть несохранённые правки
  let mdClean = '';             // текст .md на момент открытия / сохранения
  let mdSaving = false;
  let mdActiveSrc = null, mdDrag = null;   // синхронная прокрутка и перетаскивание разделителя
  const isMd = () => docKind === 'md' && !!pageInfo;
  const clientId = 'c_' + Math.random().toString(36).slice(2, 10);
  let es = null;                // EventSource окон страницы
  let connected = false, clientsCount = 1;
  let saveTimer = 0, saveSeq = 0, savingNow = false, lastRev = 0;
  let lastPushedHtml = '';      // последний успешно сохранённый HTML (чтобы не слать то же самое повторно)
  let comments = [];            // замечания текущей страницы
  let request = null;           // запрос агенту по текущей странице
  let queue = [];               // очередь запросов к агенту (замечания, отправленные пока он занят)
  let reqTimer = null;          // таймер «прошло …» в карточке запроса агенту
  let cmodalOpen = false;
  let umodalPending = null;     // { path } — файл, который хотят открыть, пока есть несохранённые в оригинал правки
  // узкие окна: панели-шторки
  const narrowMQ = window.matchMedia('(max-width: 1024px)');
  const drawer = { left: false, right: false };
  let selbarHtml = '';

  // ======================= масштаб и раскладка страницы в сцене =======================
  // Страница рендерится в iframe: «Компьютер» — шириной не меньше 1280 CSS-px (как окно браузера),
  // «Телефон» — 390 px. В режиме «По размеру» страница вписывается в сцену по ширине (и сжимается
  // transform: scale(), у страниц с брейкпоинтами остаётся десктопная раскладка). При ручном
  // масштабе scale = zoomValue; если страница шире сцены, сцена прокручивается по горизонтали.
  // Высота iframe всегда равна высоте сцены / scale — страница прокручивается внутри себя.
  // Координаты оверлея = смещение iframe в сцене + координаты страницы × scale.
  function viewSize() {
    return { w: Math.max(80, stageScroll.clientWidth - 28), h: Math.max(80, stageScroll.clientHeight - 28) };
  }
  function layoutFrame() {
    if (!frame || frameWrap.hidden) return;
    const v = viewSize(), sw = v.w, sh = v.h;
    let targetW, s;
    if (device === 'mobile') { targetW = 390; s = zoomMode === 'fit' ? Math.min(1, sw / 390) : zoomValue; }
    else { targetW = Math.max(1280, sw); s = zoomMode === 'fit' ? sw / targetW : zoomValue; }
    s = clamp(s, ZOOM_MIN, ZOOM_MAX);
    scale = s;
    frame.style.width = targetW + 'px';
    frame.style.height = Math.ceil(sh / s) + 'px';
    frame.style.transform = 'scale(' + s + ')';
    frame.style.transformOrigin = '0 0';
    frame.style.left = '0px';
    frame.style.top = '0px';
    frameWrap.style.width = Math.round(targetW * s) + 'px';
    frameWrap.style.height = Math.round(sh) + 'px';
    updateZoomUI();
    if (mode === 'edit' && !editingText) updateBox();
  }
  function frameOff() {
    const fr = frame.getBoundingClientRect(), wr = overlay.getBoundingClientRect();
    return { x: fr.left - wr.left, y: fr.top - wr.top };
  }
  function updateZoomUI() {
    if (!zoomVal) return;
    if (document.activeElement !== zoomVal) zoomVal.value = String(Math.round(scale * 100));
    zoomIn.disabled = zoomMode !== 'fit' && scale >= ZOOM_MAX - 0.0001;
    zoomOut.disabled = scale <= ZOOM_MIN + 0.0001;
    zoomFit.classList.toggle('on', zoomMode === 'fit');
  }
  // Меняет масштаб так, чтобы точка страницы под курсором (или центр сцены) осталась на месте.
  function setZoom(next, anchor) {
    if (!frameDoc) return;
    next = clamp(next, ZOOM_MIN, ZOOM_MAX);
    const prev = scale;
    const fr0 = frame.getBoundingClientRect();
    const cx = anchor ? anchor.x : fr0.left + fr0.width / 2;
    const cy = anchor ? anchor.y : fr0.top + fr0.height / 2;
    const ax = (cx - fr0.left) / prev, ay = (cy - fr0.top) / prev;
    zoomMode = 'manual'; zoomValue = next;
    layoutFrame();
    const fr1 = frame.getBoundingClientRect();
    stageScroll.scrollLeft += (fr1.left + ax * next) - cx;
    stageScroll.scrollTop += (fr1.top + ay * next) - cy;
    updateZoomUI();
    updateBox();
  }
  function zoomStep(dir) {
    const cur = scale * 100;
    let next;
    if (dir > 0) next = ZOOM_STEPS.find((z) => z * 100 > cur + 0.5) || ZOOM_MAX;
    else { const lower = ZOOM_STEPS.filter((z) => z * 100 < cur - 0.5); next = lower.length ? lower[lower.length - 1] : ZOOM_MIN; }
    setZoom(next);
  }
  function fitZoom() {
    zoomMode = 'fit'; zoomValue = 1;
    stageScroll.scrollLeft = 0; stageScroll.scrollTop = 0;
    layoutFrame();
    updateBox();
  }
  function commitZoomInput() {
    if (!zoomVal) return;
    const p = parseFloat(String(zoomVal.value || '').replace(',', '.').replace(/[^\d.]/g, ''));
    if (!isFinite(p)) { updateZoomUI(); return; }
    const q = clamp(p, ZOOM_MIN * 100, ZOOM_MAX * 100);
    if (Math.round(q) === Math.round(scale * 100)) { updateZoomUI(); return; }
    setZoom(q / 100);
    updateZoomUI();
  }

  // ======================= геометрия и правки =======================
  function geomOf(el) {
    let g = geom.get(el);
    if (g) return g;
    const cs = frameWin.getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const pos = cs.position;
    g = {
      position: pos,
      left: pos === 'static' ? 0 : (parseFloat(cs.left) || 0),
      top: pos === 'static' ? 0 : (parseFloat(cs.top) || 0),
      dx: 0, dy: 0,
      width: parseFloat(cs.width) || r.width,
      height: parseFloat(cs.height) || r.height,
      dw: 0, dh: 0,
      inlineDisplay: cs.display === 'inline',
    };
    geom.set(el, g);
    return g;
  }
  function setGeom(el, patch) {
    const g = geomOf(el);
    if (g.position === 'static' && ((patch.dx != null && patch.dx !== 0) || (patch.dy != null && patch.dy !== 0))) {
      el.style.position = 'relative';
      g.position = 'relative'; g.left = 0; g.top = 0;
    }
    if (patch.dx != null) g.dx = patch.dx;
    if (patch.dy != null) g.dy = patch.dy;
    if (g.position !== 'static') {
      el.style.left = (g.left + g.dx) + 'px';
      el.style.top = (g.top + g.dy) + 'px';
    }
    if ((patch.dw != null || patch.dh != null) && g.inlineDisplay) {
      el.style.display = 'inline-block';
      g.inlineDisplay = false;
    }
    if (patch.dw != null) {
      g.dw = patch.dw;
      // снимаем css-ограничения ширины (max-width и т.п.), иначе элемент не растянуть за их предел
      try {
        const cs = frameWin.getComputedStyle(el);
        if (cs.maxWidth !== 'none') el.style.maxWidth = 'none';
        if (cs.minWidth !== '0px') el.style.minWidth = '0px';
      } catch {}
      el.style.width = Math.max(4, g.width + g.dw) + 'px';
    }
    if (patch.dh != null) {
      g.dh = patch.dh;
      try {
        const cs = frameWin.getComputedStyle(el);
        if (cs.maxHeight !== 'none') el.style.maxHeight = 'none';
        if (cs.minHeight !== '0px') el.style.minHeight = '0px';
      } catch {}
      el.style.height = Math.max(4, g.height + g.dh) + 'px';
    }
  }
  // прямоугольник элемента в координатах документа страницы
  function docRect(el) {
    const r = el.getBoundingClientRect();
    return { x: r.left + frameWin.scrollX, y: r.top + frameWin.scrollY, w: r.width, h: r.height };
  }

  function remember(el) {
    if (!orig.has(el)) orig.set(el, { style: el.getAttribute('style'), html: el.innerHTML, attrs: {} });
    return orig.get(el);
  }
  function setAttr(el, name, val) { if (val == null) el.removeAttribute(name); else el.setAttribute(name, val); }
  function pushOp(op) {
    history.push(op);
    if (history.length > 250) history.shift();
    future.length = 0;
  }
  function styleOp(el, before, after) {
    if (before === after) return;
    pushOp({ el, kind: 'style', before: { style: before }, after: { style: after } });
  }
  function htmlOp(el, before, after) {
    if (before === after) return;
    pushOp({ el, kind: 'html', before: { html: before }, after: { html: after } });
  }
  // несколько операций одним шагом истории (групповое перетаскивание, выравнивание и т.п.)
  // selAfter — выделение после операции (по умолчанию не изменилось); вместе с selBefore
  // оно позволяет отмене/возврату восстановить всю группу, даже если часть элементов не сдвинулась
  function pushMulti(ops, selAfter) {
    ops = (ops || []).filter(Boolean);
    if (!ops.length) return;
    const selBefore = [...selection], selAfterList = selAfter ? [...selAfter] : [...selection];
    if (ops.length === 1) pushOp(Object.assign(ops[0], { selBefore, selAfter: selAfterList }));
    else pushOp({ kind: 'multi', ops, selBefore, selAfter: selAfterList });
  }
  function applySnapshot(el, snap) {
    if (snap.style !== undefined) {
      if (snap.style == null || snap.style === '') el.removeAttribute('style');
      else el.setAttribute('style', snap.style);
    }
    if (snap.html !== undefined) el.innerHTML = snap.html;
    if (snap.attrs) for (const k of Object.keys(snap.attrs)) setAttr(el, k, snap.attrs[k]);
    geom.delete(el);
  }
  function insertAt(el, parent, next) {
    if (!parent || !el) return;
    parent.insertBefore(el, next && next.parentNode === parent ? next : null);
  }
  // Позиция среди соседних ЭЛЕМЕНТОВ (текстовые узлы-пробелы между тегами не считаются):
  // перестановка запоминается как индекс «откуда» и «куда», поэтому отмена/возврат
  // не зависят от того, где оказались пробельные текстовые узлы.
  function elIndex(el) {
    return el && el.parentNode ? Array.prototype.indexOf.call(el.parentNode.children, el) : -1;
  }
  function setElIndex(el, parent, idx) {
    if (!el || !parent || !el.parentNode) return;
    const kids = [...parent.children].filter((c) => c !== el);
    const ref = (idx >= 0 && idx < kids.length) ? kids[idx] : null;
    parent.insertBefore(el, ref);
  }
  // Одна операция истории. dir: 'undo' | 'redo'. Возвращает массив затронутых элементов (для выделения)
  // или null, если операция неприменима (например, элемент уже удалён из документа).
  // Виды: style / html / reset (снимки элемента), add / remove (структура), move (перестановка
  // среди соседей: before — где было, to — где стало), multi (пачка операций).
  function applyOp(op, dir) {
    if (op.kind === 'multi') {
      const touched = [];
      const list = dir === 'undo' ? [...op.ops].reverse() : op.ops;
      for (const sub of list) {
        const t = applyOp(sub, dir);
        if (t) for (const el of t) if (el && el.isConnected && !touched.includes(el)) touched.push(el);
      }
      return touched.length || op.ops.some((s) => s.kind === 'add' || s.kind === 'remove') ? touched : null;
    }
    const el = op.el;
    switch (op.kind) {
      case 'style': case 'html': case 'reset':
        if (!el || !el.isConnected) return null;
        applySnapshot(el, dir === 'undo' ? op.before : op.after);
        return [el];
      case 'attr':
        if (!el || !el.isConnected) return null;
        setAttr(el, op.name, dir === 'undo' ? op.before : op.after);
        geom.delete(el);
        return [el];
      case 'add':
        if (!el) return null;
        if (dir === 'undo') { if (el.parentNode) el.remove(); return []; }
        insertAt(el, op.parent, op.next); return [el];
      case 'remove':
        if (!el || !op.parent) return null;
        if (dir === 'undo') { insertAt(el, op.parent, op.next); return [el]; }
        if (el.parentNode) el.remove(); return [];
      case 'move':
        if (!el || !op.parent) return null;
        setElIndex(el, op.parent, dir === 'undo' ? op.from : op.to);
        return [el];
    }
    return null;
  }
  function restoredSel(op, dir, touched) {
    const list = op ? (dir === 'undo' ? op.selBefore : op.selAfter) : null;
    if (list) return list.filter((el) => el && el.isConnected);
    return touched.filter((el) => el && el.isConnected);
  }
  function undo() {
    if (editingText) return;
    while (history.length) {
      const op = history.pop();
      const touched = applyOp(op, 'undo');
      if (!touched) continue;
      future.push(op);
      selection = new Set(restoredSel(op, 'undo', touched));
      for (const el of selection) expandTo(el);
      afterChange(); persist(); return;
    }
    syncTop();
  }
  function redo() {
    if (editingText) return;
    while (future.length) {
      const op = future.pop();
      const touched = applyOp(op, 'redo');
      if (!touched) continue;
      history.push(op);
      selection = new Set(restoredSel(op, 'redo', touched));
      for (const el of selection) expandTo(el);
      afterChange(); persist(); return;
    }
    syncTop();
  }
  function resetElement(el) {
    const o = orig.get(el); if (!o) return;
    const before = { style: el.getAttribute('style'), html: el.innerHTML };
    const after = { style: o.style, html: o.html };
    const patch = {};
    if (before.style !== o.style) patch.style = o.style;
    if (before.html !== o.html) patch.html = o.html;
    const beforeAttrs = {}, origAttrs = {};
    let attrsDiffer = false;
    for (const k of Object.keys(o.attrs || {})) {
      const cur = el.hasAttribute(k) ? el.getAttribute(k) : null;
      beforeAttrs[k] = cur; origAttrs[k] = o.attrs[k];
      if (cur !== o.attrs[k]) attrsDiffer = true;
    }
    if (attrsDiffer) { patch.attrs = origAttrs; before.attrs = beforeAttrs; after.attrs = origAttrs; }
    if (!Object.keys(patch).length) return;
    applySnapshot(el, patch);
    pushOp({ el, kind: 'reset', before, after });
    orig.delete(el);
    selection = new Set([el]);
    afterChange(); persist();
  }
  function pruneSelection() {
    for (const el of [...selection]) if (!el || !el.isConnected) selection.delete(el);
  }
  function afterChange() {
    pruneSelection();
    for (const el of selection) expandTo(el);
    updateBox();
    renderProps();
    renderLayers();
    syncTop();
  }

  // ======================= выделение =======================
  function selEls() {
    const out = [];
    for (const el of selection) if (el && el.isConnected) out.push(el);
    return out;
  }
  function one() {
    const els = selEls();
    return els.length === 1 ? els[0] : null;
  }
  // выбранные элементы без вложенных в другие выбранные (для структурных операций)
  function selRoots() {
    const els = selEls();
    return els.filter((el) => {
      for (let p = el.parentElement; p; p = p.parentElement) if (selection.has(p)) return false;
      return true;
    });
  }
  function select(el) {
    if (editingText && editingText.el !== el) finishTextEdit(false);
    selection = new Set(el ? [el] : []);
    if (el) expandTo(el);
    updateBox();
    renderProps();
    renderLayers();
    updateActbar();
  }
  function clearSel() {
    selection = new Set();
    hoverBox.hidden = true;
    updateBox();
    renderProps();
    renderLayers();
    updateActbar();
  }
  function toggleSel(el) {
    if (!el || !el.isConnected) return;
    if (selection.has(el)) selection.delete(el);
    else { selection.add(el); expandTo(el); }
    afterChange();
  }
  function selectAllVisible() {
    if (!frameDoc || !frameDoc.body) return;
    const els = [];
    for (const c of frameDoc.body.children) {
      if (LAYER_SKIP.has(c.tagName)) continue;
      const r = c.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      els.push(c); expandTo(c);
    }
    if (mode !== 'edit' && frameDoc) setMode('edit');
    selection = new Set(els);
    afterChange();
  }

  // ======================= палитра, слои, действия над элементами =======================
  function expandTo(el) {
    if (!frameDoc || !frameDoc.body || !el || el.nodeType !== 1) return;
    expanded.add(frameDoc.body);
    let a = el;
    for (let n = 0; a && a.nodeType === 1 && a !== frameDoc.documentElement && n < 80; n++, a = a.parentElement) {
      expanded.add(a);
      if (a === frameDoc.body) break;
    }
  }
  function layerName(el) {
    const tag = el.tagName.toLowerCase();
    const id = el.id ? '#' + el.id : '';
    const c = String(el.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean)[0];
    let nm = tag + id + (c ? '.' + c : '');
    if (!id && !c && el.children.length === 0) {
      const txt = String(el.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt) nm += ' · ' + (txt.length > 18 ? txt.slice(0, 18) + '…' : txt);
    }
    return nm;
  }
  function isHiddenEl(el) {
    try { return frameWin.getComputedStyle(el).display === 'none'; } catch { return false; }
  }
  // цветная метка типа элемента в дереве слоёв
  function layerColor(el) {
    const t = el.tagName;
    if (/^H[1-6]$/.test(t)) return '#7C3AED';
    if (t === 'LABEL' && el.querySelector('input[type="checkbox"],input[type="radio"]')) return '#059669';
    if (t === 'P' || t === 'SPAN' || t === 'STRONG' || t === 'EM' || t === 'B' || t === 'I' || t === 'SMALL' || t === 'LABEL' || t === 'LI' || t === 'UL' || t === 'OL' || t === 'BLOCKQUOTE' || t === 'PRE' || t === 'CODE' || t === 'FIGCAPTION' || t === 'DT' || t === 'DD') return '#475569';
    if (t === 'BUTTON' || t === 'A') return '#2563EB';
    if (t === 'INPUT') { const it = String(el.getAttribute('type') || 'text').toLowerCase(); return (it === 'checkbox' || it === 'radio') ? '#059669' : '#0891B2'; }
    if (t === 'TEXTAREA') return '#0891B2';
    if (t === 'SELECT') return '#D97706';
    if (t === 'IMG' || t === 'PICTURE' || t === 'SVG' || t === 'VIDEO' || t === 'CANVAS' || t === 'IFRAME') return '#DB2777';
    if (t === 'HR') return '#94A3B8';
    return '#64748B';
  }
  function renderLayers() {
    if (!layersEl) return;
    const keepScroll = layersEl.scrollTop;
    layerEls = [];
    if (!frameDoc || !frameDoc.body) {
      layersEl.innerHTML = '<div class="layers-empty">' + L('Открой страницу — здесь появится дерево её элементов.', 'Open a page — its element tree will appear here.') + '</div>';
      if (layerCountEl) layerCountEl.textContent = '';
      return;
    }
    expanded.add(frameDoc.body);
    const out = [];
    let total = 0;
    const walk = (parent, depth) => {
      for (const c of parent.children) {
        if (LAYER_SKIP.has(c.tagName)) continue;
        total++;
        const idx = layerEls.length; layerEls.push(c);
        let hasKids = false;
        for (const k of c.children) { if (!LAYER_SKIP.has(k.tagName)) { hasKids = true; break; } }
        const open = hasKids && expanded.has(c);
        const hid = isHiddenEl(c);
        const nm = layerName(c);
        out.push('<div class="layer' + (selection.has(c) ? ' sel' : '') + (hid ? ' hid' : '') + '" data-i="' + idx + '" style="padding-left:' + (7 + Math.min(depth, 8) * 11) + 'px">' +
          '<button type="button" class="ltog' + (hasKids ? '' : ' empty') + '" data-act="toggle" tabindex="-1">' + (hasKids ? (open ? '▾' : '▸') : '·') + '</button>' +
          '<span class="l-dot" style="background:' + layerColor(c) + '"></span>' +
          '<span class="l-name" title="' + esc(nm) + '">' + esc(nm) + '</span>' +
          '<button type="button" class="lbtn" data-act="eye" title="' + L(hid ? 'Показать' : 'Скрыть', hid ? 'Show' : 'Hide') + '">' + (hid ? EYE_OFF : EYE_ON) + '</button>' +
          '<button type="button" class="lbtn" data-act="up" title="' + L('Выше в слоях', 'Move up in layers') + '">▲</button>' +
          '<button type="button" class="lbtn" data-act="down" title="' + L('Ниже в слоях', 'Move down in layers') + '">▼</button>' +
          '<button type="button" class="lbtn" data-act="del" title="' + L('Удалить', 'Delete') + '">✕</button>' +
          '</div>');
        if (open) walk(c, depth + 1);
      }
    };
    walk(frameDoc.body, 0);
    layersEl.innerHTML = out.join('') || '<div class="layers-empty">' + L('На странице нет элементов.', 'The page has no elements.') + '</div>';
    layersEl.scrollTop = keepScroll;
    if (layerCountEl) layerCountEl.textContent = total ? '(' + total + ')' : '';
  }
  // быстрая подсветка выделенных строк (во время протяжки рамкой, без перерисовки дерева)
  function syncLayerSel() {
    if (!layersEl) return;
    for (const row of layersEl.querySelectorAll('.layer')) {
      const el = layerEls[+row.dataset.i];
      row.classList.toggle('sel', !!el && selection.has(el));
    }
  }
  function moveWith(el, fn) {
    const parent = el && el.parentNode; if (!parent) return;
    const from = elIndex(el);
    fn(parent);
    if (el.parentNode !== parent) return;
    const to = elIndex(el);
    if (to === from) return;
    pushOp({ el, kind: 'move', parent, from, to });
    selection = new Set([el]); expandTo(el); afterChange(); persist();
  }
  function toggleHidden(el) {
    if (!el || !el.parentNode) return;
    const hidden = isHiddenEl(el);
    const before = el.getAttribute('style') || '';
    if (hidden) {
      const prev = hiddenPrev.get(el);
      if (prev) el.style.display = prev; else el.style.removeProperty('display');
      hiddenPrev.delete(el);
      if (el.getAttribute('style') === '') el.removeAttribute('style');
    } else {
      hiddenPrev.set(el, el.style.display || '');
      el.style.display = 'none';
    }
    const after = el.getAttribute('style') || '';
    styleOp(el, before, after);
    if (!hidden) for (const x of [...selection]) if (x === el || el.contains(x)) selection.delete(x);
    geom.delete(el);
    afterChange(); persist();
  }
  function stripClone(clone) {
    if (clone.id) clone.removeAttribute('id');
    clone.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    clone.querySelectorAll('[contenteditable], [data-live-prev-display]').forEach((n) => { n.removeAttribute('contenteditable'); n.removeAttribute('data-live-prev-display'); });
  }
  // удалить один элемент (кнопка ✕ в строке слоёв)
  function deleteEl(el) {
    if (!el || !el.parentNode) return;
    const parent = el.parentNode, next = el.nextSibling;
    if (editingText && (editingText.el === el || el.contains(editingText.el))) finishTextEdit(true);
    el.remove();
    pushOp({ el, kind: 'remove', parent, next });
    for (const x of [...selection]) if (x === el || el.contains(x)) selection.delete(x);
    afterChange(); persist();
  }
  // дублировать выбранное (одно или несколько)
  function duplicateSelection() {
    const roots = selRoots(); if (!roots.length || !frameWin) return;
    const created = [], ops = [];
    for (const el of roots) {
      const parent = el.parentElement; if (!parent) continue;
      if (editingText && (editingText.el === el || el.contains(editingText.el))) finishTextEdit(true);
      remember(el);
      const cs = frameWin.getComputedStyle(el);
      const clone = el.cloneNode(true);
      stripClone(clone);
      const l = (parseFloat(cs.left) || 0) + 16, t = (parseFloat(cs.top) || 0) + 16;
      if (cs.position === 'static') clone.style.position = 'relative';
      clone.style.left = l + 'px'; clone.style.top = t + 'px';
      parent.insertBefore(clone, el.nextSibling);
      created.push(clone);
      ops.push({ el: clone, kind: 'add', parent, next: clone.nextSibling });
    }
    if (!created.length) return;
    pushMulti(ops, created);
    selection = new Set(created);
    for (const c of created) expandTo(c);
    afterChange(); persist();
  }
  // удалить выбранное (одно или несколько)
  function deleteSelection() {
    const roots = selRoots(); if (!roots.length) return;
    const ops = [];
    for (const el of roots) {
      const parent = el.parentElement; if (!parent) continue;
      if (editingText && (editingText.el === el || el.contains(editingText.el))) finishTextEdit(true);
      const next = el.nextSibling;
      el.remove();
      ops.push({ el, kind: 'remove', parent, next });
    }
    pushMulti(ops, []);
    selection = new Set();
    afterChange(); persist();
  }
  function copySelection() {
    const roots = selRoots(); if (!roots.length) return;
    clipboard = roots.map((el) => {
      const cs = frameWin ? frameWin.getComputedStyle(el) : null;
      return {
        clone: el.cloneNode(true),
        parent: el.parentElement,
        after: el,
        left: cs ? (parseFloat(cs.left) || 0) : 0,
        top: cs ? (parseFloat(cs.top) || 0) : 0,
        position: cs ? cs.position : 'static',
      };
    });
    toast(L('Скопировано: ', 'Copied: ') + clipboard.length);
  }
  // вставка — как «Дублировать»: копия встаёт рядом с оригиналом (в том же родителе, следом за ним)
  // со сдвигом +16 px; если оригинал уже удалён — в конец его прежнего родителя
  function pasteClipboard() {
    if (!clipboard || !clipboard.length || !frameDoc || !frameDoc.body) return;
    const created = [], ops = [];
    for (const item of clipboard) {
      const c = item.clone.cloneNode(true);
      stripClone(c);
      const sameDoc = !!item.parent && item.parent.ownerDocument === frameDoc && item.parent.isConnected;
      const parent = sameDoc ? item.parent : frameDoc.body;
      if (item.position === 'static') c.style.position = 'relative';
      c.style.left = (item.left + 16) + 'px'; c.style.top = (item.top + 16) + 'px';
      const anchor = (sameDoc && item.after && item.after.parentElement === parent) ? item.after : null;
      const next = anchor ? anchor.nextSibling : null;
      parent.insertBefore(c, next);
      ops.push({ el: c, kind: 'add', parent, next });
      created.push(c);
    }
    pushMulti(ops, created);
    selection = new Set(created);
    for (const c of created) expandTo(c);
    afterChange(); persist();
  }
  // сдвинуть элемент на dx,dy (px) и вернуть операцию истории
  function moveOp(el, dx, dy) {
    if (!dx && !dy) return null;
    remember(el);
    const before = el.getAttribute('style') || '';
    const g = geomOf(el);
    setGeom(el, { dx: g.dx + dx, dy: g.dy + dy });
    const after = el.getAttribute('style') || '';
    geom.delete(el);
    return after !== before ? { el, kind: 'style', before: { style: before }, after: { style: after } } : null;
  }
  function nudge(dx, dy) {
    const els = selRoots(); if (!els.length) return;
    pushMulti(els.map((el) => moveOp(el, dx, dy)));
    afterChange(); persist();
  }
  function moveLayer(el, dir) {
    if (!el || !el.parentNode) return;
    if (dir < 0) {
      const p = el.previousElementSibling; if (!p) return;
      moveWith(el, (parent) => parent.insertBefore(el, p));
    } else {
      const n = el.nextElementSibling; if (!n) return;
      moveWith(el, (parent) => parent.insertBefore(n, el));
    }
  }
  // «На передний план» / «На задний план» для выбранного (одного или нескольких)
  function reorderSelection(kind) {
    const roots = selRoots(); if (!roots.length) return;
    const byParent = new Map();
    for (const el of roots) {
      const p = el.parentElement; if (!p) continue;
      if (!byParent.has(p)) byParent.set(p, []);
      byParent.get(p).push(el);
    }
    const ops = [];
    for (const [parent, list] of byParent) {
      if (kind === 'front') {
        for (const el of list) {
          if (el === parent.lastElementChild) continue;
          const from = elIndex(el);
          parent.appendChild(el);
          const to = elIndex(el);
          if (to !== from) ops.push({ el, kind: 'move', parent, from, to });
        }
      } else {
        const fromMap = new Map(list.map((el) => [el, elIndex(el)]));
        // вставляем выбранные в начало в исходном порядке, не трогая уже стоящие первыми
        let ref = parent.firstElementChild;
        for (const el of list) {
          if (el === ref) { ref = ref.nextElementSibling; continue; }
          parent.insertBefore(el, ref);
        }
        for (const el of list) {
          const to = elIndex(el);
          if (to !== fromMap.get(el)) ops.push({ el, kind: 'move', parent, from: fromMap.get(el), to });
        }
      }
    }
    if (!ops.length) return;
    pushMulti(ops);
    selection = new Set(roots);
    afterChange(); persist();
  }
  // выровнять выбранное по общему краю (left|hcenter|right|top|vcenter|bottom)
  // Вложенные в выбранные элементы едут вместе с родителем и отдельно не выравниваются.
  function alignSelection(kind) {
    const els = selRoots();
    if (els.length < 2) { toast(selEls().length > 1 ? L('Для выравнивания нужно 2+ элемента, не вложенных друг в друга', 'Select 2+ elements that are not nested inside each other to align') : L('Для выравнивания нужно 2+ элемента', 'Select 2+ elements to align')); return; }
    const rs = els.map((el) => ({ el, r: docRect(el) }));
    const x1 = Math.min(...rs.map((o) => o.r.x)), y1 = Math.min(...rs.map((o) => o.r.y));
    const x2 = Math.max(...rs.map((o) => o.r.x + o.r.w)), y2 = Math.max(...rs.map((o) => o.r.y + o.r.h));
    const ops = [];
    for (const o of rs) {
      let nx = o.r.x, ny = o.r.y;
      if (kind === 'left') nx = x1;
      else if (kind === 'hcenter') nx = x1 + (x2 - x1 - o.r.w) / 2;
      else if (kind === 'right') nx = x2 - o.r.w;
      else if (kind === 'top') ny = y1;
      else if (kind === 'vcenter') ny = y1 + (y2 - y1 - o.r.h) / 2;
      else if (kind === 'bottom') ny = y2 - o.r.h;
      ops.push(moveOp(o.el, Math.round(nx - o.r.x), Math.round(ny - o.r.y)));
    }
    const list = ops.filter(Boolean);
    if (!list.length) return;
    pushMulti(list);
    afterChange(); persist();
  }
  // равные промежутки: axis 'h' — в ряд, 'v' — в столбец (нужно 3+)
  function distributeSelection(axis) {
    const els = selRoots();
    if (els.length < 3) { toast(selEls().length >= 3 ? L('Для равных промежутков нужно 3+ элемента, не вложенных друг в друга', 'Select 3+ elements that are not nested inside each other for equal spacing') : L('Для равных промежутков нужно 3+ элемента', 'Select 3+ elements for equal spacing')); return; }
    const key = axis === 'h' ? 'x' : 'y', size = axis === 'h' ? 'w' : 'h';
    const items = els.map((el) => { const r = docRect(el); return { el, r, c: r[key] + r[size] / 2 }; });
    items.sort((a, b) => a.c - b.c);
    const first = items[0], last = items[items.length - 1];
    const span = (last.r[key] + last.r[size]) - first.r[key];
    let sum = 0; for (const it of items) sum += it.r[size];
    const gap = (span - sum) / (items.length - 1);
    let pos = first.r[key];
    const ops = [];
    for (const it of items) {
      const d = Math.round(pos - it.r[key]);
      ops.push(axis === 'h' ? moveOp(it.el, d, 0) : moveOp(it.el, 0, d));
      pos += it.r[size] + gap;
    }
    const list = ops.filter(Boolean);
    if (!list.length) return;
    pushMulti(list);
    afterChange(); persist();
  }

  // ======================= «Автовыравнивание»: локальный расчёт (без агента) =======================
  // Выбранные 2+ элемента: общий край, равные промежутки, близкие размеры к одному (ширина и высота),
  // однотипные элементы внутри блоков (заголовки/текст по верху, кнопки по низу), шаг сетки 8 px.
  // Один элемент: привязка к контейнеру (край/центр, если рядом) и к сетке 8 px.
  // Вся страница: только явные ряды и столбцы соседних элементов (расхождение до 16 px) + сетка.
  const snap8 = (v) => Math.round(v / GRID) * GRID;
  function visibleRect(el, opts) {
    if (!el || !el.isConnected) return null;
    if (el.namespaceURI && el.namespaceURI !== 'http://www.w3.org/1999/xhtml') return null;
    const tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK' || tag === 'META' || tag === 'NOSCRIPT' || tag === 'TEMPLATE' || tag === 'HEAD' || tag === 'TITLE') return null;
    const cs = frameWin.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return null;
    if (opts && opts.skipFixed && cs.position === 'fixed') return null;
    const r = docRect(el);
    if (r.w < 1 || r.h < 1) return null;
    return r;
  }
  // сдвиг (dx, dy) и/или изменение размера (dw, dh) элемента — одной операцией истории
  function geomOp(el, dx, dy, dw, dh) {
    dx = Math.round(dx || 0); dy = Math.round(dy || 0); dw = Math.round(dw || 0); dh = Math.round(dh || 0);
    if (!dx && !dy && !dw && !dh) return null;
    remember(el);
    const before = el.getAttribute('style') || '';
    const g = geomOf(el);
    const patch = {};
    if (dx || dy) { patch.dx = g.dx + dx; patch.dy = g.dy + dy; }
    if (dw) patch.dw = g.dw + dw;
    if (dh) patch.dh = g.dh + dh;
    setGeom(el, patch);
    const after = el.getAttribute('style') || '';
    geom.delete(el);
    return after !== before ? { el, kind: 'style', before: { style: before }, after: { style: after } } : null;
  }
  const medianOf = (vals) => {
    const s = [...vals].sort((a, b) => a - b);
    const n = s.length;
    return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  };
  const FORM_TAGS = new Set(['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA']);
  const INNER_CONTROL_TAGS = new Set(['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA']);
  // «тип» блока для уравнивания размеров: одинаковый тег; элементы форм считаются одним типом
  const alignTypeOf = (el) => (FORM_TAGS.has(el.tagName) ? '#form' : el.tagName);
  const innerKeyOf = (el) => {
    const cls = [...el.classList].sort().join('.');
    return el.tagName + (cls ? '.' + cls : '');
  };
  // Выравнивание однотипных элементов внутри выбранных блоков (после выравнивания самих блоков):
  // если структура блоков схожа — заголовки и текст по верхнему краю (равный отступ сверху),
  // кнопки/ссылки/поля — по нижнему (равный отступ снизу). Сдвиг относительный (position:relative).
  function innerAlignOps(roots) {
    const ops = [];
    let moved = 0;
    if (!roots || roots.length < 2) return { ops, moved };
    const rootRects = roots.map((el) => docRect(el));
    const maps = roots.map((root) => {
      const cand = [];
      for (const el of root.querySelectorAll('*')) {
        if (el.namespaceURI && el.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
        const isControl = INNER_CONTROL_TAGS.has(el.tagName);
        // только «листья» (без вложенных элементов) и элементы управления
        if (!isControl && el.children.length) continue;
        cand.push({ el, key: innerKeyOf(el) });
      }
      const candSet = new Set(cand.map((c) => c.el));
      const m = new Map();
      for (const c of cand) {
        let nested = false;
        for (let p = c.el.parentElement; p && p !== root; p = p.parentElement) {
          if (candSet.has(p)) { nested = true; break; }
        }
        if (nested || !visibleRect(c.el)) continue;
        const arr = m.get(c.key);
        if (arr) arr.push(c.el); else m.set(c.key, [c.el]);
      }
      return m;
    });
    const allKeys = new Set();
    for (const m of maps) for (const k of m.keys()) allKeys.add(k);
    if (!allKeys.size) return { ops, moved };
    const common = [...allKeys].filter((k) => maps.every((m) => m.has(k)));
    // структуры должны быть похожи: общих ключей не меньше половины
    if (!common.length || common.length / allKeys.size < 0.5) return { ops, moved };
    for (const key of common) {
      const count = maps[0].get(key).length;
      if (!maps.every((m) => m.get(key).length === count)) continue;
      for (let i = 0; i < count; i++) {
        const group = maps.map((m) => m.get(key)[i]);
        const rects = group.map((el) => visibleRect(el));
        if (rects.some((r) => !r)) continue;
        if (INNER_CONTROL_TAGS.has(group[0].tagName)) {
          // кнопки и поля — к общей нижней линии: равный отступ от низа блока
          const insets = rects.map((r, j) => rootRects[j].h - ((r.y + r.h) - rootRects[j].y));
          const targetInset = Math.min(...insets);
          for (let j = 0; j < group.length; j++) {
            const dy = (rootRects[j].y + rootRects[j].h - targetInset) - (rects[j].y + rects[j].h);
            if (Math.abs(dy) < 0.5) continue;
            const op = geomOp(group[j], 0, dy, 0, 0);
            if (op) { ops.push(op); moved++; }
          }
        } else {
          // заголовки и текст — к общей верхней линии: равный отступ от верха блока
          const topInsets = rects.map((r, j) => r.y - rootRects[j].y);
          const targetTop = medianOf(topInsets);
          for (let j = 0; j < group.length; j++) {
            const dy = (rootRects[j].y + targetTop) - rects[j].y;
            if (Math.abs(dy) < 0.5) continue;
            const op = geomOp(group[j], 0, dy, 0, 0);
            if (op) { ops.push(op); moved++; }
          }
        }
      }
    }
    return { ops, moved };
  }
  function autoAlignSelection(els) {
    const items = els.map((el) => ({ el, r: docRect(el) }));
    if (items.length < 2) return null;
    const cxs = items.map((o) => o.r.x + o.r.w / 2), cys = items.map((o) => o.r.y + o.r.h / 2);
    const spreadX = Math.max(...cxs) - Math.min(...cxs), spreadY = Math.max(...cys) - Math.min(...cys);
    const isRow = spreadX >= spreadY;
    const main = isRow ? 'x' : 'y', msize = isRow ? 'w' : 'h';
    const cross = isRow ? 'y' : 'x', csize = isRow ? 'h' : 'w';
    const list = [...items].sort((a, b) => a.r[main] - b.r[main]);
    const targetCross = snap8(Math.min(...items.map((o) => o.r[cross])));
    // размеры к одному стандарту (медиана): только для однотипных блоков с близкими размерами (до 24 px)
    const sameType = items.every((o) => alignTypeOf(o.el) === alignTypeOf(items[0].el));
    const commonSize = (vals) => {
      if (!sameType) return null;
      const mn = Math.min(...vals), mx = Math.max(...vals);
      if (mx - mn > 0.5 && mx - mn <= 24) return Math.round(medianOf(vals));
      return null;
    };
    // Не сжимаем кнопки/ссылки с неразрывным текстом меньше «текст + padding + рамка»:
    // иначе текст вылезает в padding и отступы слева/справа становятся разными.
    const nowrapMinSize = (el, sizeKey) => {
      try {
        const cs = frameWin.getComputedStyle(el);
        if (cs.whiteSpace !== 'nowrap' && cs.whiteSpace !== 'pre') return null;
        const range = frameDoc.createRange();
        range.selectNodeContents(el);
        const rr = range.getBoundingClientRect();
        const sum = (a, b) => (parseFloat(cs[a]) || 0) + (parseFloat(cs[b]) || 0);
        if (sizeKey === 'w') return rr.width + sum('paddingLeft', 'paddingRight') + sum('borderLeftWidth', 'borderRightWidth');
        return rr.height + sum('paddingTop', 'paddingBottom') + sum('borderTopWidth', 'borderBottomWidth');
      } catch { return null; }
    };
    const shrinkFits = (sizeKey, target) => target == null || items.every((o) => {
      if (target >= o.r[sizeKey] - 0.5) return true;
      const min = nowrapMinSize(o.el, sizeKey);
      return min == null || target >= min - 0.5;
    });
    let targetMainSize = commonSize(items.map((o) => o.r[msize]));
    if (!shrinkFits(msize, targetMainSize)) targetMainSize = null;
    let targetCrossSize = commonSize(items.map((o) => o.r[csize]));
    if (!shrinkFits(csize, targetCrossSize)) targetCrossSize = null;
    const sizeMainOf = (o) => (targetMainSize != null ? targetMainSize : o.r[msize]);
    // равные промежутки: крайние границы группы сохраняются, промежуток считается уже с новыми размерами
    const newMain = list.map((o) => o.r[main]);
    let equalized = false;
    if (list.length >= 3 || (list.length === 2 && targetMainSize != null)) {
      const first = list[0], last = list[list.length - 1];
      const span = (last.r[main] + last.r[msize]) - first.r[main];
      let sum = 0; for (const o of list) sum += sizeMainOf(o);
      const gap = (span - sum) / (list.length - 1);
      if (gap >= -0.5) {
        if (list.length >= 3) equalized = true;
        let pos = first.r[main];
        for (let k = 0; k + 1 < list.length; k++) { newMain[k] = pos; pos += sizeMainOf(list[k]) + gap; }
        newMain[list.length - 1] = first.r[main] + span - sizeMainOf(last);
      }
    }
    const rootOps = [];
    const styleBefore = new Map(list.map((o) => [o.el, o.el.getAttribute('style') || '']));
    // 1) сначала размеры: изменение ширины/высоты может сдвинуть соседей в потоке (flex/блоки)
    for (const o of list) {
      const diffMain = targetMainSize != null ? targetMainSize - o.r[msize] : 0;
      const diffCross = targetCrossSize != null ? targetCrossSize - o.r[csize] : 0;
      const dMain = Math.abs(diffMain) >= 0.5 ? diffMain : 0;
      const dCross = Math.abs(diffCross) >= 0.5 ? diffCross : 0;
      const dw = isRow ? dMain : dCross;
      const dh = isRow ? dCross : dMain;
      if (dw || dh) geomOp(o.el, 0, 0, dw, dh);
    }
    // 2) затем положение: прямоугольники меряем заново после изменения размеров
    for (let k = 0; k < list.length; k++) {
      const o = list[k];
      const cur = docRect(o.el);
      const tx = isRow ? newMain[k] : targetCross;
      const ty = isRow ? targetCross : newMain[k];
      const dx = Math.round(tx - cur.x), dy = Math.round(ty - cur.y);
      if (dx || dy) geomOp(o.el, dx, dy, 0, 0);
      const after = o.el.getAttribute('style') || '';
      // размер и сдвиг элемента — одна операция истории
      if (after !== styleBefore.get(o.el)) {
        rootOps.push({ el: o.el, kind: 'style', before: { style: styleBefore.get(o.el) }, after: { style: after } });
      }
    }
    // внутренние элементы считаем уже после изменения размеров и положения блоков
    const inner = innerAlignOps(list.map((o) => o.el));
    const ops = [...rootOps, ...inner.ops];
    if (!ops.length) return { ops: [], hint: L('Нечего выравнивать — выбранное уже ровно', 'Nothing to align — the selection is already even') };
    const parts = [rootOps.length ? (isRow ? L('Выровнено в ряд', 'Aligned in a row') : L('Выровнено в столбец', 'Aligned in a column')) : L('Выровнено внутри', 'Aligned inside')];
    parts.push(L('элементов: ', 'elements: ') + items.length);
    if (equalized) parts.push(L('равные промежутки', 'equal gaps'));
    if (targetMainSize != null && targetCrossSize != null) parts.push(L('одинаковые размеры', 'same size'));
    else if (targetMainSize != null) parts.push(isRow ? L('одинаковая ширина', 'same width') : L('одинаковая высота', 'same height'));
    else if (targetCrossSize != null) parts.push(isRow ? L('одинаковая высота', 'same height') : L('одинаковая ширина', 'same width'));
    if (inner.moved) parts.push(L('внутренние элементы: ', 'inner elements: ') + inner.moved);
    return { ops, msg: parts.join(' · ') };
  }
  function autoAlignOne(el) {
    const r = docRect(el);
    const TOL = 16;
    const pick = (cur, cands) => {
      let best = null, bd = Infinity;
      for (const c of cands) { const d = Math.abs(cur - c); if (d < bd) { bd = d; best = c; } }
      return bd <= TOL ? Math.round(best) : null;
    };
    let nx = null, ny = null;
    const parent = el.parentElement;
    if (parent && parent !== frameDoc.body && parent !== frameDoc.documentElement) {
      const pr = parent.getBoundingClientRect();
      const x1 = pr.left + frameWin.scrollX + parent.clientLeft, y1 = pr.top + frameWin.scrollY + parent.clientTop;
      const pw = parent.clientWidth, ph = parent.clientHeight;
      if (pw > r.w && ph > r.h) {
        nx = pick(r.x, [x1, x1 + (pw - r.w) / 2, x1 + pw - r.w]);
        ny = pick(r.y, [y1, y1 + (ph - r.h) / 2, y1 + ph - r.h]);
      }
    }
    const snappedX = nx == null, snappedY = ny == null;
    if (snappedX) nx = snap8(r.x);
    if (snappedY) ny = snap8(r.y);
    const dx = Math.round(nx - r.x), dy = Math.round(ny - r.y);
    const op = geomOp(el, dx, dy);
    if (!op) return { ops: [], hint: L('Элемент уже ровно стоит', 'The element is already in place') };
    const how = [];
    if (!snappedX) how.push(L('по горизонтали — к контейнеру', 'horizontally — to the container'));
    else if (dx) how.push(L('по горизонтали — к сетке 8 px', 'horizontally — to the 8 px grid'));
    if (!snappedY) how.push(L('по вертикали — к контейнеру', 'vertically — to the container'));
    else if (dy) how.push(L('по вертикали — к сетке 8 px', 'vertically — to the 8 px grid'));
    return { ops: [op], msg: L('Элемент выровнен: ', 'Element aligned: ') + how.join(', ') };
  }
  function autoAlignPage() {
    const ops = [];
    const TOL = 16;
    const kidsOf = (parent) => {
      const out = [];
      for (const el of parent.children) {
        const r = visibleRect(el, { skipFixed: true });
        if (r) out.push({ el, r });
      }
      return out;
    };
    const parents = [frameDoc.body, ...frameDoc.body.querySelectorAll('*')];
    const pass = (axis) => {
      const main = axis === 'row' ? 'x' : 'y', msize = axis === 'row' ? 'w' : 'h';
      const cross = axis === 'row' ? 'y' : 'x', csize = axis === 'row' ? 'h' : 'w';
      for (const parent of parents) {
        if (!parent.isConnected) continue;
        const kids = kidsOf(parent);
        if (kids.length < 2) continue;
        // группа = элементы на одной поперечной полосе (перекрытие по Y для ряда, по X для столбца)
        const arr = kids.map((o) => ({ ...o, cc: o.r[cross] + o.r[csize] / 2 })).sort((a, b) => a.cc - b.cc);
        const groups = [];
        let cur = null, curTop = 0, curBot = 0;
        for (const it of arr) {
          const top = it.r[cross], bot = top + it.r[csize];
          if (cur) {
            const overlap = Math.min(curBot, bot) - Math.max(curTop, top);
            if (overlap > 0.5 * Math.min(it.r[csize], curBot - curTop)) {
              cur.push(it); curTop = Math.min(curTop, top); curBot = Math.max(curBot, bot);
              continue;
            }
          }
          cur = [it]; curTop = top; curBot = bot; groups.push(cur);
        }
        for (const g of groups) {
          if (g.length < 2) continue;
          const seq = [...g].sort((a, b) => a.r[main] - b.r[main]);
          // элементы идут друг за другом без заметных перекрытий по основной оси
          let clear = true;
          for (let k = 0; k + 1 < seq.length; k++) {
            if (seq[k + 1].r[main] < seq[k].r[main] + seq[k].r[msize] - 2) { clear = false; break; }
          }
          if (!clear) continue;
          const cvals = seq.map((o) => o.r[cross]);
          const cmin = Math.min(...cvals), cmax = Math.max(...cvals);
          if (cmax - cmin > TOL) continue;   // это не ряд/столбец — не трогаем
          const sortedC = [...cvals].sort((a, b) => a - b);
          const medC = sortedC.length % 2 ? sortedC[(sortedC.length - 1) / 2] : (sortedC[sortedC.length / 2 - 1] + sortedC[sortedC.length / 2]) / 2;
          const targetCross = snap8(medC);
          const newMain = seq.map((o) => o.r[main]);
          // равные промежутки, если их разброс уже небольшой (до 24 px)
          if (seq.length >= 3) {
            const gaps = [];
            for (let k = 0; k + 1 < seq.length; k++) gaps.push(seq[k + 1].r[main] - (seq[k].r[main] + seq[k].r[msize]));
            const gmin = Math.min(...gaps), gmax = Math.max(...gaps);
            if (gmax - gmin <= 24) {
              const first = seq[0], last = seq[seq.length - 1];
              const span = (last.r[main] + last.r[msize]) - first.r[main];
              let sum = 0; for (const o of seq) sum += o.r[msize];
              const gap = (span - sum) / (seq.length - 1);
              let pos = first.r[main];
              for (let k = 0; k < seq.length - 1; k++) { newMain[k] = pos; pos += seq[k].r[msize] + gap; }
              newMain[seq.length - 1] = last.r[main];
            }
          }
          for (let k = 0; k < seq.length; k++) {
            const o = seq[k];
            const dm = Math.round(newMain[k] - o.r[main]);
            const dc = Math.round(targetCross - o.r[cross]);
            const op = axis === 'row' ? geomOp(o.el, dm, dc) : geomOp(o.el, dc, dm);
            if (op) { ops.push(op); o.r = docRect(o.el); }
          }
        }
      }
    };
    pass('row');
    pass('col');   // прямоугольники перечитываются заново: ряды уже сдвинуты
    if (!ops.length) return { ops: [], hint: L('Нечего выравнивать — всё уже ровно', 'Nothing to align — everything is already even') };
    const moved = new Set(ops.map((o) => o.el));
    return { ops, msg: L('Автовыравнивание: поправлено элементов — ', 'Auto-align: elements fixed — ') + moved.size };
  }
  // Корни для «Автовыравнивания». Рамка выделения захватывает и контейнер, и всё его содержимое
  // (например, .cards + 3 карточки + их заголовки/текст/кнопки): selRoots() вернул бы один
  // контейнер, и выравнивался бы он сам. Если выбранные дети верхнего уровня (ближайшие выбранные
  // потомки) их 2+ и вместе занимают весь контейнер (без отступов/полей), выравниваем их.
  function autoAlignRoots() {
    const roots = selRoots();
    if (roots.length !== 1) return roots;
    const root = roots[0];
    const kids = [];
    for (const el of selection) {
      if (el === root || !el.isConnected) continue;
      if (el.parentElement === root) kids.push(el);
    }
    if (kids.length < 2) return roots;
    // Группа однотипных блоков, выделенная рамкой вместе с контейнером: все видимые дети выбраны.
    // Это надёжнее проверки «дети занимают весь прямоугольник»: после первого выравнивания остатки
    // margin (например, margin-top у карточек в flex-ряду) оставляют пустую полосу у края контейнера.
    // Разнотипные дети (заголовок, текст, кнопка внутри одной карточки) группой не считаются.
    const childEls = [...root.children].filter((c) => visibleRect(c));
    const allKidsSelected = childEls.length >= 2 && childEls.every((c) => selection.has(c));
    const sameKind = kids.every((k) => alignTypeOf(k) === alignTypeOf(kids[0]));
    if (allKidsSelected && sameKind) return kids;
    const rr = docRect(root);
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const k of kids) {
      const r = docRect(k);
      x1 = Math.min(x1, r.x); y1 = Math.min(y1, r.y);
      x2 = Math.max(x2, r.x + r.w); y2 = Math.max(y2, r.y + r.h);
    }
    const eps = 2;
    const covers = x1 <= rr.x + eps && y1 <= rr.y + eps && x2 >= rr.x + rr.w - eps && y2 >= rr.y + rr.h - eps;
    return covers ? kids : roots;
  }
  function autoAlign() {
    if (!frameDoc || !frameWin || !page) return;
    if (editingText) finishTextEdit(false);
    if (mode !== 'edit') setMode('edit');
    const roots = autoAlignRoots();
    let res;
    if (roots.length >= 2) res = autoAlignSelection(roots);
    else if (roots.length === 1) res = autoAlignOne(roots[0]);
    else res = autoAlignPage();
    if (!res || !res.ops || !res.ops.length) { toast((res && res.hint) || L('Нечего выравнивать', 'Nothing to align')); return; }
    pushMulti(res.ops);
    afterChange(); persist();
    toast(res.msg);
  }

  function buildNewElement(type) {
    const doc = frameDoc;
    const font = 'font-family:"Segoe UI",Tahoma,Arial,sans-serif;';
    const abs = 'position:absolute;margin:0;box-sizing:border-box;';
    let el = null;
    switch (type) {
      case 'heading':
        el = doc.createElement('h2');
        el.textContent = L('Заголовок', 'Heading');
        el.style.cssText = abs + font + 'font-size:32px;font-weight:700;line-height:1.2;color:#1B1917;width:340px;';
        break;
      case 'text':
        el = doc.createElement('p');
        el.textContent = L('Немного текста…', 'Some text…');
        el.style.cssText = abs + font + 'font-size:15px;font-weight:400;line-height:1.45;color:#44403C;width:300px;';
        break;
      case 'button':
        el = doc.createElement('button');
        el.type = 'button'; el.textContent = L('Кнопка', 'Button');
        el.style.cssText = abs + font + 'height:40px;padding:0 16px;border:none;border-radius:10px;background:#4F46E5;color:#fff;font-size:14px;font-weight:600;cursor:pointer;white-space:nowrap;';
        break;
      case 'input':
        el = doc.createElement('input');
        el.type = 'text'; el.placeholder = L('Поле ввода', 'Input field');
        el.style.cssText = abs + font + 'height:40px;width:240px;padding:0 12px;border:1.5px solid #D6D3D1;border-radius:10px;background:#fff;color:#1B1917;font-size:14px;';
        break;
      case 'checkbox': {
        el = doc.createElement('label');
        el.style.cssText = abs + font + 'display:inline-flex;align-items:center;gap:8px;font-size:14px;font-weight:500;color:#1B1917;cursor:pointer;white-space:nowrap;';
        const cb = doc.createElement('input');
        cb.type = 'checkbox'; cb.style.cssText = 'width:16px;height:16px;margin:0;';
        const sp = doc.createElement('span'); sp.textContent = L('Чекбокс', 'Checkbox');
        el.appendChild(cb); el.appendChild(sp);
        break;
      }
      case 'select': {
        el = doc.createElement('select');
        el.style.cssText = abs + font + 'height:40px;width:240px;padding:0 10px;border:1.5px solid #D6D3D1;border-radius:10px;background:#fff;color:#1B1917;font-size:14px;';
        for (const v of L('Вариант 1|Вариант 2|Вариант 3', 'Option 1|Option 2|Option 3').split('|')) { const o = doc.createElement('option'); o.textContent = v; el.appendChild(o); }
        break;
      }
      case 'image': {
        el = doc.createElement('img');
        const imgLabel = L('Картинка', 'Image');
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="280" height="180" viewBox="0 0 280 180"><rect width="280" height="180" rx="14" fill="#E7E5E4"/><g fill="none" stroke="#8A847B" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="116" y="58" width="48" height="38" rx="5"/><circle cx="129" cy="70" r="3.5" fill="#8A847B" stroke="none"/><path d="M120 90l10-10 8 8 6-6 12 12"/></g><text x="140" y="122" text-anchor="middle" font-family="Segoe UI,Arial,sans-serif" font-size="13" font-weight="600" fill="#8A847B">' + imgLabel + '</text></svg>';
        el.alt = imgLabel;
        el.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        el.style.cssText = abs + 'width:280px;height:180px;display:block;border-radius:14px;';
        break;
      }
      case 'block':
        el = doc.createElement('div');
        el.style.cssText = abs + 'width:260px;height:140px;background:#fff;border:1.5px solid #E7E5E4;border-radius:16px;box-shadow:0 18px 40px -18px rgba(27,25,23,.30),0 2px 6px rgba(27,25,23,.06);';
        break;
      case 'divider':
        el = doc.createElement('hr');
        el.style.cssText = abs + 'width:260px;height:0;border:none;border-top:2px solid #D6D3D1;';
        break;
      default: return null;
    }
    return el;
  }
  function addElement(type) {
    if (!frameDoc || !frameDoc.body || !frameWin) return;
    const def = PALETTE.find((t) => t.type === type);
    const el = buildNewElement(type);
    if (!el) return;
    const win = frameWin;
    const vw = win.innerWidth || 1000, vh = win.innerHeight || 700;
    const w = def ? def.w : 200, h = def ? def.h : 40;
    el.style.left = Math.round((win.scrollX || 0) + Math.max(16, (vw - w) / 2)) + 'px';
    el.style.top = Math.round((win.scrollY || 0) + Math.max(16, (vh - h) / 2 - 40)) + 'px';
    frameDoc.body.appendChild(el);
    pushOp({ el, kind: 'add', parent: frameDoc.body, next: null });
    remember(el);
    selection = new Set([el]); expandTo(el);
    geom.delete(el);
    if (isNarrow()) setDrawer('left', false);
    afterChange(); persist();
  }
  function renderPalette() {
    if (!paletteEl) return;
    paletteEl.innerHTML = PALETTE.map((t) => { const lb = L(t.label, t.labelEn); return '<button type="button" class="pal" data-type="' + t.type + '" title="' + L('Добавить: ', 'Add: ') + esc(lb) + '"><span class="pal-ico" style="background:' + t.color + '">' + t.glyph + '</span><span class="pal-name">' + esc(lb) + '</span>' + info('pal_' + t.type) + '</button>'; }).join('');
  }
  function updateActbar() {
    const on = selEls().length > 0;
    if (actbarEl) actbarEl.querySelectorAll('button[data-act]').forEach((b) => { b.disabled = !on; });
    if (btnComment) btnComment.disabled = !on || !frameDoc;
    renderSelbar();
  }
  function selectFromTree(el) {
    if (!el || !el.isConnected) return;
    if (mode !== 'edit' && frameDoc) setMode('edit');
    select(el);
    try { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch {}
    updateBox();
  }

  // ======================= рамки выделения и доп. графика оверлея =======================
  function elLabel(el) {
    const tag = el.tagName.toLowerCase();
    const id = el.id ? '#' + el.id : '';
    const cls = String(el.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((c) => '.' + c).join('');
    return '<' + tag + id + cls + '>';
  }
  function renderExtra(els, fo, multi) {
    const w = frameWin;
    let html = '';
    if (multi && els && els.length) {
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (!r.width && !r.height) continue;
        html += '<div class="ov-ring dim" style="left:' + fmt(fo.x + r.left * scale) + 'px;top:' + fmt(fo.y + r.top * scale) + 'px;width:' + fmt(Math.max(1, r.width * scale)) + 'px;height:' + fmt(Math.max(1, r.height * scale)) + 'px"></div>';
      }
    }
    // оранжевый пунктир вокруг элементов, к которым есть замечания
    if (frameDoc && comments.length) {
      const cmtEls = new Set();
      for (const c of comments) {
        for (const s of (c.target || [])) {
          let e = null;
          try { e = frameDoc.querySelector(s); } catch { e = null; }
          if (e && e.isConnected) cmtEls.add(e);
        }
      }
      for (const el of cmtEls) {
        const r = el.getBoundingClientRect();
        if (!r.width && !r.height) continue;
        html += '<div class="ov-ring cmt" style="left:' + fmt(fo.x + r.left * scale) + 'px;top:' + fmt(fo.y + r.top * scale) + 'px;width:' + fmt(Math.max(1, r.width * scale)) + 'px;height:' + fmt(Math.max(1, r.height * scale)) + 'px"></div>';
      }
    }
    if (w && drag) {
      if (drag.kind === 'marquee' && drag.rect) {
        const m = drag.rect;
        html += '<div class="ov-marquee" style="left:' + fmt(fo.x + (m.x - w.scrollX) * scale) + 'px;top:' + fmt(fo.y + (m.y - w.scrollY) * scale) + 'px;width:' + fmt(m.w * scale) + 'px;height:' + fmt(m.h * scale) + 'px"></div>';
      }
      if (drag.guides) {
        for (const gx of drag.guides.v) html += '<div class="ov-guide v" style="left:' + fmt(fo.x + (gx - w.scrollX) * scale) + 'px"></div>';
        for (const gy of drag.guides.h) html += '<div class="ov-guide h" style="top:' + fmt(fo.y + (gy - w.scrollY) * scale) + 'px"></div>';
      }
    }
    if (html !== extraSig) { extraSig = html; ovExtra.innerHTML = html; }
  }
  function updateBox() {
    if (mode !== 'edit' || !frameDoc) {
      selBox.hidden = true; multiBox.hidden = true;
      if (extraSig) { extraSig = ''; ovExtra.innerHTML = ''; }
      return;
    }
    const els = editingText ? [] : selEls();
    const fo = frameOff();
    const marqueeOn = !!(drag && drag.kind === 'marquee');
    if (!els.length) {
      selBox.hidden = true; multiBox.hidden = true;
      renderExtra(els, fo, false);
      return;
    }
    if (els.length === 1 && !marqueeOn) {
      const r = els[0].getBoundingClientRect();
      selBox.hidden = false; multiBox.hidden = true;
      selBox.style.left = fmt(fo.x + r.left * scale) + 'px';
      selBox.style.top = fmt(fo.y + r.top * scale) + 'px';
      selBox.style.width = fmt(Math.max(1, r.width * scale)) + 'px';
      selBox.style.height = fmt(Math.max(1, r.height * scale)) + 'px';
      selTag.textContent = elLabel(els[0]) + '  ' + Math.round(r.width) + '×' + Math.round(r.height);
      selTag.classList.toggle('below', fo.y + r.top * scale < 26);
      renderExtra(els, fo, false);
      return;
    }
    selBox.hidden = true;
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      x1 = Math.min(x1, r.left); y1 = Math.min(y1, r.top); x2 = Math.max(x2, r.right); y2 = Math.max(y2, r.bottom);
    }
    if (!isFinite(x1)) { multiBox.hidden = true; renderExtra(els, fo, true); return; }
    multiBox.hidden = false;
    multiBox.style.left = fmt(fo.x + x1 * scale) + 'px';
    multiBox.style.top = fmt(fo.y + y1 * scale) + 'px';
    multiBox.style.width = fmt(Math.max(1, (x2 - x1) * scale)) + 'px';
    multiBox.style.height = fmt(Math.max(1, (y2 - y1) * scale)) + 'px';
    multiTag.textContent = L('Выбрано: ', 'Selected: ') + els.length + ' · ' + Math.round(x2 - x1) + '×' + Math.round(y2 - y1) + L(' — тяни любой, двигаются все', ' — drag any, all move together');
    multiTag.classList.toggle('below', fo.y + y1 * scale < 26);
    renderExtra(els, fo, true);
  }
  function startTick() {
    cancelAnimationFrame(tickRaf);
    const tick = () => {
      if (mode !== 'edit') { tickRaf = 0; return; }
      let gone = false;
      for (const el of [...selection]) if (!el || !el.isConnected) { selection.delete(el); gone = true; }
      if (gone) { renderProps(); renderLayers(); updateActbar(); }
      if (!editingText) updateBox();
      tickRaf = requestAnimationFrame(tick);
    };
    tickRaf = requestAnimationFrame(tick);
  }
  function stopTick() { cancelAnimationFrame(tickRaf); tickRaf = 0; }

  // ======================= указатель: выделение, перетаскивание, ручки =======================
  function localPoint(e) {
    const r = frame.getBoundingClientRect();
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
  }
  function pick(x, y) {
    if (!frameDoc) return null;
    let el = null;
    try { el = frameDoc.elementFromPoint(x, y); } catch { el = null; }
    if (!el) return null;
    if (el === frameDoc.body || el === frameDoc.documentElement) return null;
    if (SKIP_TAGS.has(el.tagName)) return null;
    return el;
  }
  // Магнитные направляющие: края и центры соседних элементов + края/центр страницы.
  // tx, ty — куда встанет левый верхний угол «ведущего» элемента (координаты документа).
  function smartSnap(primEl, prim, tx, ty) {
    const w = frameWin, th = SNAP_PX / scale;
    const docEl = w.document.documentElement;
    const docW = Math.max(docEl.scrollWidth, w.innerWidth), docH = Math.max(docEl.scrollHeight, w.innerHeight);
    const vT = [0, docW / 2, docW], hT = [0, docH / 2, docH];
    const parent = primEl.parentElement;
    if (parent) {
      for (const c of parent.children) {
        if (c === primEl || selection.has(c) || LAYER_SKIP.has(c.tagName)) continue;
        const r = c.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const x = r.left + w.scrollX, y = r.top + w.scrollY;
        vT.push(x, x + r.width / 2, x + r.width);
        hT.push(y, y + r.height / 2, y + r.height);
      }
    }
    let bestV = null, bestH = null;
    const vL = [tx, tx + prim.w / 2, tx + prim.w];
    const hL = [ty, ty + prim.h / 2, ty + prim.h];
    for (const t of vT) for (const l of vL) { const d = t - l; if (Math.abs(d) <= th && (!bestV || Math.abs(d) < Math.abs(bestV.d))) bestV = { d, at: t }; }
    for (const t of hT) for (const l of hL) { const d = t - l; if (Math.abs(d) <= th && (!bestH || Math.abs(d) < Math.abs(bestH.d))) bestH = { d, at: t }; }
    return { dx: bestV ? bestV.d : 0, dy: bestH ? bestH.d : 0, gv: bestV ? [bestV.at] : [], gh: bestH ? [bestH.at] : [] };
  }
  function beginMove(primary, e) {
    // двигаются только «внешние» выбранные элементы: вложенные в них едут вместе с родителем
    // (иначе вложенный сдвинулся бы дважды). Ведущий — сам primary или его выбранный предок.
    const els = selRoots(); if (!els.length || !frameWin) return;
    let prim = primary;
    if (!els.includes(prim)) {
      for (let a = primary && primary.parentElement; a; a = a.parentElement) if (els.includes(a)) { prim = a; break; }
      if (!els.includes(prim)) prim = els[0];
    }
    const orig = new Map();
    for (const el of els) {
      remember(el);
      const r = el.getBoundingClientRect();
      const g = geomOf(el);
      orig.set(el, {
        docX: r.left + frameWin.scrollX, docY: r.top + frameWin.scrollY, w: r.width, h: r.height,
        dx: g.dx, dy: g.dy, beforeStyle: el.getAttribute('style') || '',
      });
    }
    drag = { kind: 'move', el: prim, startX: e.clientX, startY: e.clientY, orig, moved: false, guides: null };
    hoverBox.hidden = true;
  }
  function beginResize(el, handle, e) {
    remember(el);
    const r = el.getBoundingClientRect();
    const g = geomOf(el);
    drag = {
      kind: 'resize', el, handle, startX: e.clientX, startY: e.clientY,
      orig: { x: r.left + frameWin.scrollX, y: r.top + frameWin.scrollY, w: r.width, h: r.height },
      g0: { dx: g.dx, dy: g.dy, dw: g.dw, dh: g.dh },
      beforeStyle: el.getAttribute('style') || '', moved: false,
    };
    hoverBox.hidden = true;
  }

  function onOverlayDown(e) {
    if (mode !== 'edit' || !frameDoc || editingText) return;
    if (e.button === 2) {
      // правая кнопка + протяжка — рамка выделения (работает в любом месте страницы, даже если всё занято элементами)
      const pt = localPoint(e);
      drag = {
        kind: 'marquee', right: true, startX: e.clientX, startY: e.clientY,
        sdoc: { x: pt.x + frameWin.scrollX, y: pt.y + frameWin.scrollY },
        additive: e.shiftKey, base: new Set(selection), moved: false, rect: null,
      };
      e.preventDefault();
      return;
    }
    if (e.button !== 0) return;
    try { window.focus(); } catch {}
    const t = e.target;
    if (t && t.classList && t.classList.contains('h')) {
      const el = one(); if (!el) return;
      beginResize(el, t.dataset.h, e);
      e.preventDefault();
      return;
    }
    // бейдж «Выбрано: N · Ш×В» над группой — за него можно ухватиться и тащить всё выделение
    if (t && t.closest && t.closest('.multi-box .sel-tag')) {
      const roots = selRoots();
      if (roots.length) { beginMove(roots[0], e); e.preventDefault(); return; }
    }
    const pt = localPoint(e);
    // Ctrl+ЛКМ — «схватить» холст и тащить (когда страница увеличена); без движения по элементу —
    // как обычный Ctrl+клик: добавить/убрать элемент из выделения.
    if (e.ctrlKey || e.metaKey) {
      const el = pick(pt.x, pt.y);
      drag = { kind: 'pan', startX: e.clientX, startY: e.clientY, sl: stageScroll.scrollLeft, st: stageScroll.scrollTop, lastX: e.clientX, lastY: e.clientY, moved: false, ctrlEl: el };
      e.preventDefault();
      return;
    }
    const el = pick(pt.x, pt.y);
    if (!el) {
      drag = {
        kind: 'marquee', startX: e.clientX, startY: e.clientY,
        sdoc: { x: pt.x + frameWin.scrollX, y: pt.y + frameWin.scrollY },
        additive: e.shiftKey, base: new Set(selection), moved: false, rect: null,
      };
      e.preventDefault();
      return;
    }
    if (e.shiftKey) {
      if (selection.has(el)) selection.delete(el); else { selection.add(el); expandTo(el); }
      if (!selection.size) { drag = null; afterChange(); e.preventDefault(); return; }
      beginMove(el, e);
      afterChange();
      e.preventDefault();
      return;
    }
    if (!selection.has(el)) select(el);
    beginMove(el, e);
    e.preventDefault();
  }

  function onWindowMove(e) {
    if (mode !== 'edit' || !frameDoc) return;
    if (drag) {
      if (drag.kind === 'none') return;
      const px = e.clientX - drag.startX, py = e.clientY - drag.startY;
      if (drag.kind === 'pan') {
        if (!drag.moved && Math.abs(px) + Math.abs(py) < 3) return;
        drag.moved = true;
        overlay.classList.add('panning');
        const mx = e.clientX - drag.lastX, my = e.clientY - drag.lastY;
        drag.lastX = e.clientX; drag.lastY = e.clientY;
        // Влево-вправо едет сцена, если есть запас прокрутки; остаток — сама страница.
        let restX = mx, restY = my;
        const maxSl = stageScroll.scrollWidth - stageScroll.clientWidth;
        if (maxSl > 0 && restX !== 0) {
          const before = stageScroll.scrollLeft;
          stageScroll.scrollLeft = clamp(before - restX, 0, maxSl);
          restX -= (before - stageScroll.scrollLeft);
        }
        // Вверх-вниз сцена обычно не прокручивается (холст по высоте = окно) — листаем страницу внутри iframe.
        const maxSt = stageScroll.scrollHeight - stageScroll.clientHeight;
        if (maxSt > 0 && restY !== 0) {
          const before = stageScroll.scrollTop;
          stageScroll.scrollTop = clamp(before - restY, 0, maxSt);
          restY -= (before - stageScroll.scrollTop);
        }
        if ((restX !== 0 || restY !== 0) && frameWin) {
          frameWin.scrollBy(-restX / scale, -restY / scale);
          if (mode === 'edit') updateBox();
        }
        return;
      }
      if (drag.kind === 'marquee') {
        if (!drag.moved && Math.abs(px) + Math.abs(py) < 4) return;
        drag.moved = true;
        const w = frameWin, cur = localPoint(e);
        const cx = cur.x + w.scrollX, cy = cur.y + w.scrollY;
        const docEl = w.document.documentElement;
        const docW = Math.max(docEl.scrollWidth, w.innerWidth), docH = Math.max(docEl.scrollHeight, w.innerHeight);
        const x1 = clamp(Math.min(drag.sdoc.x, cx), 0, docW), y1 = clamp(Math.min(drag.sdoc.y, cy), 0, docH);
        const x2 = clamp(Math.max(drag.sdoc.x, cx), 0, docW), y2 = clamp(Math.max(drag.sdoc.y, cy), 0, docH);
        drag.rect = { x: Math.round(x1), y: Math.round(y1), w: Math.round(x2 - x1), h: Math.round(y2 - y1) };
        selection = new Set(drag.additive ? drag.base : []);
        // Внутрь рамки попадают ВСЕ элементы, включая вложенные: элементы, чей прямоугольник
        // целиком лежит в рамке. Идём по дереву сверху вниз; ветку, не пересекающую рамку, пропускаем.
        const inside = (r) => {
          const ex = r.left + w.scrollX, ey = r.top + w.scrollY;
          return ex >= x1 - 1 && ey >= y1 - 1 && ex + r.width <= x2 + 1 && ey + r.height <= y2 + 1;
        };
        const hits = (r) => {
          const ex = r.left + w.scrollX, ey = r.top + w.scrollY;
          return ex < x2 && ex + r.width > x1 && ey < y2 && ey + r.height > y1;
        };
        const walkMarquee = (parent) => {
          for (const c of parent.children) {
            if (LAYER_SKIP.has(c.tagName)) continue;
            const r = c.getBoundingClientRect();
            if (!r.width && !r.height) continue;
            if (!hits(r)) continue;
            if (inside(r) && !selection.has(c)) { selection.add(c); expandTo(c); }
            if (c.tagName !== 'SVG') walkMarquee(c);
          }
        };
        if (w.document.body) walkMarquee(w.document.body);
        hoverBox.hidden = true;
        updateBox();
        syncLayerSel();
        updateActbar();
        return;
      }
      if (!drag.moved) {
        // «Мёртвая зона»: случайное дрожание мыши при клике не должно двигать/тянуть элемент
        // (не меньше 4 px на экране и 4 px в координатах страницы)
        const distScreen = Math.hypot(px, py), distDoc = distScreen / (scale || 1);
        if (distScreen < 4 || distDoc < 4) return;
      }
      drag.moved = true;
      hoverBox.hidden = true;
      if (drag.kind === 'move') {
        let dx = px / scale, dy = py / scale, gv = [], gh = [];
        const prim = drag.orig.get(drag.el); if (!prim) return;
        if (!e.altKey) {
          // шаг 8 px от исходной позиции: элемент, стоявший не на сетке, не прыгает к ближайшей линии
          dx = Math.round(dx / GRID) * GRID;
          dy = Math.round(dy / GRID) * GRID;
          const res = smartSnap(drag.el, prim, prim.docX + dx, prim.docY + dy);
          dx += res.dx; dy += res.dy; gv = res.gv; gh = res.gh;
        }
        for (const [el, o] of drag.orig) {
          if (!el.isConnected) continue;
          setGeom(el, { dx: o.dx + dx, dy: o.dy + dy });
        }
        drag.guides = (gv.length || gh.length) ? { v: gv, h: gh } : null;
        updateBox();
        return;
      }
      if (drag.kind === 'resize') {
        const el = drag.el; if (!el || !el.isConnected) return;
        const dx = px / scale, dy = py / scale;
        const o = drag.orig, hnd = drag.handle;
        let x1 = o.x, y1 = o.y, x2 = o.x + o.w, y2 = o.y + o.h;
        if (hnd.includes('e')) x2 = o.x + o.w + dx;
        if (hnd.includes('w')) x1 = o.x + dx;
        if (hnd.includes('s')) y2 = o.y + o.h + dy;
        if (hnd.includes('n')) y1 = o.y + dy;
        if (!e.altKey) {
          // к сетке 8 px притягиваются только те края, которые тянет ручка (неподвижные остаются на месте)
          if (hnd.includes('e')) x2 = Math.round(x2 / GRID) * GRID;
          if (hnd.includes('w')) x1 = Math.round(x1 / GRID) * GRID;
          if (hnd.includes('s')) y2 = Math.round(y2 / GRID) * GRID;
          if (hnd.includes('n')) y1 = Math.round(y1 / GRID) * GRID;
        }
        const MIN = 4;
        if (x2 - x1 < MIN) { if (hnd.includes('w')) x1 = x2 - MIN; else x2 = x1 + MIN; }
        if (y2 - y1 < MIN) { if (hnd.includes('n')) y1 = y2 - MIN; else y2 = y1 + MIN; }
        const ndx = x1 - o.x, ndy = y1 - o.y, ndw = (x2 - x1) - o.w, ndh = (y2 - y1) - o.h;
        const patch = { dx: drag.g0.dx + ndx, dy: drag.g0.dy + ndy };
        if (hnd.includes('e') || hnd.includes('w')) patch.dw = drag.g0.dw + ndw;
        if (hnd.includes('n') || hnd.includes('s')) patch.dh = drag.g0.dh + ndh;
        setGeom(el, patch);
        drag.moved = true;
        updateBox();
        return;
      }
      return;
    }
    // подсветка элемента под курсором (без нажатия)
    if (editingText) { hoverBox.hidden = true; return; }
    const fr = frame.getBoundingClientRect();
    if (e.clientX < fr.left || e.clientY < fr.top || e.clientX > fr.right || e.clientY > fr.bottom) { hoverBox.hidden = true; return; }
    const pt = localPoint(e);
    const el = pick(pt.x, pt.y);
    if (!el || selection.has(el)) { hoverBox.hidden = true; return; }
    const r = el.getBoundingClientRect();
    const fo = frameOff();
    hoverBox.style.left = fmt(fo.x + r.left * scale) + 'px'; hoverBox.style.top = fmt(fo.y + r.top * scale) + 'px';
    hoverBox.style.width = fmt(r.width * scale) + 'px'; hoverBox.style.height = fmt(r.height * scale) + 'px';
    hoverBox.hidden = false;
  }

  function onWindowUp(e) {
    const d = drag; drag = null;
    overlay.classList.remove('panning');
    if (!d || d.kind === 'none') {
      if (d && Math.abs(e.clientX - d.startX) + Math.abs(e.clientY - d.startY) <= 3) clearSel();
      return;
    }
    if (d.kind === 'pan') {
      if (!d.moved && d.ctrlEl) toggleSel(d.ctrlEl);
      else updateBox();
      return;
    }
    if (d.kind === 'marquee') {
      if (!d.moved && !d.additive && !d.right) selection = new Set();
      hoverBox.hidden = true;
      afterChange();
      return;
    }
    if (!d.moved) {
      // клик без движения — сбрасываем кэш геометрии, чтобы он не устарел к следующей правке
      if (d.kind === 'move' && d.orig) for (const el of d.orig.keys()) geom.delete(el);
      if (d.kind === 'resize' && d.el) geom.delete(d.el);
      updateBox();
      return;
    }
    if (d.kind === 'move') {
      const ops = [];
      for (const [el, o] of d.orig) {
        if (!el.isConnected) continue;
        const after = el.getAttribute('style') || '';
        if (after !== o.beforeStyle) {
          ops.push({ el, kind: 'style', before: { style: o.beforeStyle }, after: { style: after } });
          geom.delete(el);
        }
      }
      pushMulti(ops);
      afterChange();
      if (ops.length) persist();
      return;
    }
    if (d.kind === 'resize') {
      const el = d.el;
      if (!el || !el.isConnected) { afterChange(); return; }
      const after = el.getAttribute('style') || '';
      styleOp(el, d.beforeStyle, after);
      geom.delete(el);
      selection = new Set([el]);
      afterChange(); persist();
    }
  }
  function onOverlayLeave() { if (!drag) hoverBox.hidden = true; }
  function onOverlayDblClick(e) {
    if (mode !== 'edit' || !frameDoc) return;
    const pt = localPoint(e);
    const el = pick(pt.x, pt.y);
    if (!el) return;
    e.preventDefault();
    select(el);
    startTextEdit(el);
  }
  function onOverlayWheel(e) {
    if (mode !== 'edit' || !frameDoc) return;
    // Alt+колесо — масштаб холста к точке под курсором. Ctrl+колесо не перехватываем:
    // это стандартный зум браузера (он меняет масштаб всего окна), поэтому не мешаем ему.
    if (e.altKey) {
      e.preventDefault();
      const dy = e.deltaMode === 1 ? e.deltaY * 18 : e.deltaMode === 2 ? e.deltaY * 300 : e.deltaY;
      if (!dy) return;
      const factor = clamp(Math.exp(-dy * 0.0015), 0.7, 1.4);
      setZoom(scale * factor, { x: e.clientX, y: e.clientY });
      return;
    }
    if (e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const pt = localPoint(e);
    let node = null;
    try { node = frameDoc.elementFromPoint(pt.x, pt.y); } catch {}
    let scrolled = false;
    while (node && node !== frameDoc.body && node !== frameDoc.documentElement) {
      const cs = frameWin.getComputedStyle(node);
      const oy = /(auto|scroll|overlay)/.test(cs.overflowY) && node.scrollHeight > node.clientHeight + 1;
      const ox = /(auto|scroll|overlay)/.test(cs.overflowX) && node.scrollWidth > node.clientWidth + 1;
      if ((e.deltaY && oy) || (e.deltaX && ox)) {
        if (oy) node.scrollTop += e.deltaY / scale;
        if (ox) node.scrollLeft += e.deltaX / scale;
        scrolled = true; break;
      }
      node = node.parentElement;
    }
    if (!scrolled) frameWin.scrollBy(e.deltaX / scale, e.deltaY / scale);
    updateBox();
  }

  // ======================= правка текста двойным кликом =======================
  function onTextBlur() { finishTextEdit(false); }
  function startTextEdit(el) {
    if (!el || mode !== 'edit' || !frameDoc) return;
    finishTextEdit(false);
    remember(el);
    editingText = { el, before: el.innerHTML };
    el.setAttribute('contenteditable', 'true');
    el.style.outline = 'none';
    el.style.caretColor = (getComputedStyle(document.documentElement).getPropertyValue('--accent-2') || '').trim() || '#16A34A';
    el.style.cursor = 'text';
    overlay.classList.add('text-editing');
    hoverBox.hidden = true; selBox.hidden = true; multiBox.hidden = true;
    renderSelbar();
    try { el.focus({ preventScroll: true }); } catch {}
    try {
      const rg = frameDoc.createRange(); rg.selectNodeContents(el); rg.collapse(false);
      const s = frameWin.getSelection(); s.removeAllRanges(); s.addRange(rg);
    } catch {}
    el.addEventListener('blur', onTextBlur);
  }
  function finishTextEdit(cancel) {
    const t = editingText; if (!t) return;
    editingText = null;
    const el = t.el;
    try { el.removeEventListener('blur', onTextBlur); } catch {}
    overlay.classList.remove('text-editing');
    try {
      el.removeAttribute('contenteditable');
      el.style.outline = ''; el.style.caretColor = ''; el.style.cursor = '';
      if ((el.getAttribute('style') || '') === '') el.removeAttribute('style');
    } catch {}
    if (!el.isConnected) { afterChange(); return; }
    if (cancel) el.innerHTML = t.before;
    else htmlOp(el, t.before, el.innerHTML);
    geom.delete(el);
    selection = new Set([el]);
    afterChange();
    if (!cancel) persist();
  }

  // ======================= свойства =======================
  function hexOf(c) {
    const m = String(c || '').match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const q = m[1].split(',').map((x) => parseFloat(x));
    if (q.length < 3) return null;
    if (q.length > 3 && !(q[3] > 0.05)) return null;
    const h = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
    return '#' + h(q[0]) + h(q[1]) + h(q[2]);
  }
  function normHex(v) {
    let s = String(v || '').trim().toLowerCase();
    if (!s.startsWith('#')) s = '#' + s;
    if (/^#[0-9a-f]{3}$/.test(s)) s = '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
    return /^#[0-9a-f]{6}$/.test(s) ? s : null;
  }
  function isButtonEl(el) {
    if (!el) return false;
    if (el.tagName === 'BUTTON') return true;
    return el.tagName === 'INPUT' && /^(button|submit|reset)$/i.test(String(el.getAttribute('type') || ''));
  }
  function alignOf(cs) {
    const a = String(cs.textAlign || '');
    if (a === 'center') return 'center';
    if (a === 'right' || a === 'end') return 'right';
    return 'left';
  }
  // вертикальное выравнивание содержимого: top | middle | bottom
  function valignKey(v) {
    const a = String(v || '');
    if (a === 'center') return 'middle';
    if (a === 'flex-end' || a === 'end' || a === 'right' || a === 'bottom') return 'bottom';
    return 'top';
  }
  function valignOf(el, cs) {
    const d = String(cs.display || '');
    if (isButtonEl(el)) {
      // кнопка сама центрирует текст; после нашей правки (display:flex) смотрим align-items
      if (/(^|\s)(inline-)?flex(\s|$)/.test(d)) return valignKey(cs.alignItems);
      return 'middle';
    }
    if (d.indexOf('flex') >= 0) {
      if (String(cs.flexDirection || '').indexOf('column') === 0) return valignKey(cs.justifyContent);
      return valignKey(cs.alignItems);
    }
    if (d === 'table-cell') return valignKey(cs.verticalAlign);
    return valignKey(cs.alignContent);
  }
  // прижать содержимое элемента к верху / по центру / к низу (для блочных — align-content,
  // для flex-контейнеров — по главной/поперечной оси, для кнопок — временный inline-flex)
  function applyVerticalAlign(val) {
    const el = one(); if (!el || !frameWin) return;
    const key = val === 'middle' ? 'middle' : val === 'bottom' ? 'bottom' : 'top';
    remember(el);
    const before = el.getAttribute('style') || '';
    const cs = frameWin.getComputedStyle(el);
    const s = el.style;
    const flexVal = key === 'top' ? 'flex-start' : key === 'middle' ? 'center' : 'flex-end';
    const d = String(cs.display || '');
    const isFlex = /(^|\s)(inline-)?flex(\s|$)/.test(d);
    if (isButtonEl(el)) {
      if (!isFlex) {
        // кнопка центрирует текст сама; чтобы прижать его к верху или низу, делаем её flex-контейнером,
        // а горизонтальное положение сохраняем по прежнему text-align
        s.display = 'inline-flex';
        const a = alignOf(cs);
        s.justifyContent = a === 'left' ? 'flex-start' : a === 'right' ? 'flex-end' : 'center';
      }
      s.alignItems = flexVal;
    } else if (isFlex) {
      if (String(cs.flexDirection || '').indexOf('column') === 0) s.justifyContent = flexVal;
      else s.alignItems = flexVal;
    } else if (d === 'table-cell') {
      s.verticalAlign = key;
    } else {
      s.alignContent = key === 'top' ? 'start' : key === 'middle' ? 'center' : 'end';
    }
    const after = el.getAttribute('style') || '';
    if (after === before) { renderProps(); return; }
    styleOp(el, before, after);
    geom.delete(el);
    afterChange(); persist();
  }
  function applyStyleProp(kind, val) {
    const el = one(); if (!el || !frameWin) return;
    remember(el);
    const before = el.getAttribute('style') || '';
    const cs = frameWin.getComputedStyle(el);
    const s = el.style;
    switch (kind) {
      case 'color': s.color = val; break;
      case 'bg': s.backgroundColor = val; break;
      case 'fs': s.fontSize = val + 'px'; break;
      case 'fw': s.fontWeight = String(val); break;
      case 'align':
        s.textAlign = val;
        // у кнопки, ставшей flex-контейнером (после вертикального выравнивания), горизонтальный сдвиг задаёт justify-content
        if (isButtonEl(el) && /(^|\s)(inline-)?flex(\s|$)/.test(String(cs.display || ''))) {
          s.justifyContent = val === 'left' ? 'flex-start' : val === 'right' ? 'flex-end' : 'center';
        }
        break;
      case 'radius': s.borderRadius = val + 'px'; break;
      case 'bw':
        if (val > 0 && (!cs.borderTopStyle || cs.borderTopStyle === 'none')) s.borderStyle = 'solid';
        s.borderWidth = val + 'px';
        break;
      case 'bc': s.borderColor = val; break;
      case 'op': s.opacity = String(val); break;
      case 'shadow': s.boxShadow = val ? SHADOW_CSS : 'none'; break;
    }
    const after = el.getAttribute('style') || '';
    if (after === before) return;
    styleOp(el, before, after);
    geom.delete(el);
    afterChange(); persist();
  }
  function applyPos(kind, value) {
    const el = one();
    if (!el || !frameWin || !isFinite(value)) { renderProps(); return; }
    remember(el);
    const before = el.getAttribute('style') || '';
    const r = el.getBoundingClientRect();
    if (kind === 'x') setGeom(el, { dx: Math.round(value - (r.left + frameWin.scrollX)) });
    else if (kind === 'y') setGeom(el, { dy: Math.round(value - (r.top + frameWin.scrollY)) });
    else if (kind === 'w') setGeom(el, { dw: Math.round(value - r.width) });
    else if (kind === 'h') setGeom(el, { dh: Math.round(value - r.height) });
    const after = el.getAttribute('style') || '';
    if (after === before) { renderProps(); return; }
    styleOp(el, before, after);
    geom.delete(el);
    afterChange(); persist();
  }
  function applyText(el, value) {
    remember(el);
    const before = el.innerHTML;
    el.textContent = value;
    const after = el.innerHTML;
    htmlOp(el, before, after);
    geom.delete(el);
    afterChange(); persist();
  }
  // правка атрибута (src, alt, placeholder, checked…) с записью в историю и в список «как было»
  function attrOp(el, name, value) {
    if (!el || !el.isConnected) return false;
    const before = el.hasAttribute(name) ? el.getAttribute(name) : null;
    const after = value == null ? null : String(value);
    if (before === after) return false;
    remember(el);
    const o = orig.get(el);
    if (!(name in o.attrs)) o.attrs[name] = before;
    setAttr(el, name, after);
    pushOp({ el, kind: 'attr', name, before, after });
    geom.delete(el);
    afterChange(); persist();
    return true;
  }
  function applySelectOptions(el, lines) {
    const chosen = [...el.options].find((o) => o.selected);
    const chosenText = chosen ? chosen.textContent : '';
    remember(el);
    const before = el.innerHTML;
    el.innerHTML = lines.map((o) => '<option' + (o === chosenText ? ' selected' : '') + '>' + esc(o) + '</option>').join('');
    const after = el.innerHTML;
    if (after === before) return false;
    htmlOp(el, before, after);
    geom.delete(el);
    afterChange(); persist();
    return true;
  }
  function applySelectValue(el, value) {
    const opts = [...el.options];
    if (!opts.some((o) => o.textContent === value)) { renderProps(); return false; }
    remember(el);
    const before = el.innerHTML;
    for (const o of opts) { if (o.textContent === value) o.setAttribute('selected', ''); else o.removeAttribute('selected'); }
    const after = el.innerHTML;
    if (after === before) return false;
    htmlOp(el, before, after);
    geom.delete(el);
    afterChange(); persist();
    return true;
  }

  function renderProps() {
    if (!propsEl) return;
    updateActbar();
    if (!frameDoc) {
      propsEl.innerHTML = '<div class="phint">' + L('Открой HTML-страницу кнопкой <b>«Открыть…»</b> вверху. Страница покажется как в браузере; переключи <b>«Редактирование»</b>, чтобы выбирать и править её элементы.', 'Open an HTML page with the <b>“Open…”</b> button at the top. The page will be shown as in a browser; switch to <b>“Edit”</b> to select and adjust its elements.') + '</div>';
      return;
    }
    if (mode !== 'edit') {
      propsEl.innerHTML = '<div class="phint">' + L('Сейчас режим <b>просмотра</b> — страница работает как в обычном браузере: кликай, вводи текст, открывай меню.<br><br>Переключи вверху <b>«Редактирование»</b>, чтобы выбирать элементы и менять их.', 'You are in <b>View</b> mode — the page works like in a regular browser: click, type, open menus.<br><br>Switch to <b>“Edit”</b> at the top to select elements and change them.') + '</div>';
      return;
    }
    const els = selEls();
    if (!els.length) {
      propsEl.innerHTML = '<div class="phint">' + L(
        '<b>Выбери элемент</b> на странице — здесь появятся его текст, цвета, шрифт и размеры.' +
        '<ul><li>Клик — выбрать элемент</li><li>Тащи мышкой — двигать (сетка 8 px; <b>Alt</b> — свободно)</li><li>Тащи за ручки — менять размер</li><li>Двойной клик — править текст</li>' +
        '<li><b>Shift+клик</b> или <b>Ctrl+клик</b> — выбрать несколько</li><li><b>Рамка мышкой</b> (правая кнопка + протяжка или по пустому месту) — выделить все элементы внутри рамки, включая вложенные</li><li><b>Ctrl+A</b> — выделить все блоки</li>' +
        '<li>Стрелки — сдвинуть на 1 px (с Shift — на 10)</li><li><b>Alt+колесо</b> — масштаб, <b>Ctrl+ЛКМ</b> — тащить холст</li><li>Колесо мыши — прокрутка страницы</li><li>Ctrl+Z / Ctrl+Y — отменить / вернуть</li></ul>',
        '<b>Select an element</b> on the page — its text, colors, font, and size will appear here.' +
        '<ul><li>Click — select an element</li><li>Drag with the mouse — move (8 px grid; <b>Alt</b> — free)</li><li>Drag the handles — resize</li><li>Double-click — edit text</li>' +
        '<li><b>Shift+click</b> or <b>Ctrl+click</b> — select several</li><li><b>Marquee</b> (right button + drag, or drag over empty space) — select all elements inside the frame, including nested ones</li><li><b>Ctrl+A</b> — select all blocks</li>' +
        '<li>Arrows — move by 1 px (with Shift — by 10)</li><li><b>Alt+wheel</b> — zoom, <b>Ctrl+LMB</b> — drag the canvas</li><li>Mouse wheel — scroll the page</li><li>Ctrl+Z / Ctrl+Y — undo / redo</li></ul>'
      ) + '</div>';
      return;
    }
    if (els.length > 1) {
      propsEl.innerHTML =
        '<div class="p-title"><span class="l-dot" style="background:var(--accent)"></span><b>' + L('Выбрано: ', 'Selected: ') + els.length + '</b></div>' +
        '<div class="phint">' + L('Тяни любой выбранный элемент или бейдж «Выбрано: N · Ш×В» — переместятся все вместе (стрелки на клавиатуре тоже двигают всю группу). Вложенные в выбранные элементы двигаются вместе с родителем и отдельно не сдвигаются.', 'Drag any selected element or the “Selected: N · W×H” badge — they all move together (the arrow keys also move the whole group). Elements nested inside the selected ones move with their parent and are not moved separately.') + '</div>' +
        '<div class="p-sec">' + L('Выровнять вручную ', 'Align manually ') + info('alignSel') + '</div>' +
        '<div class="alignbtns">' +
        '<button type="button" data-malign="left">' + L('⯇ лево', '⯇ left') + '</button><button type="button" data-malign="hcenter">' + L('↔ центр', '↔ center') + '</button><button type="button" data-malign="right">' + L('право ⯈', 'right ⯈') + '</button>' +
        '<button type="button" data-malign="top">' + L('⯅ верх', '⯅ top') + '</button><button type="button" data-malign="vcenter">' + L('↕ центр', '↕ middle') + '</button><button type="button" data-malign="bottom">' + L('низ ⯆', 'bottom ⯆') + '</button></div>' +
        '<div class="mini-cap">' + L('Равные промежутки ', 'Equal spacing ') + info('dist') + '</div>' +
        '<div class="alignbtns two">' +
        '<button type="button" data-mdist="h" title="' + L('Одинаковые промежутки между элементами по горизонтали (нужно 3+)', 'Equal horizontal gaps between elements (3+ required)') + '">' + L('⇹ равные промежутки в ряд', '⇹ equal gaps in a row') + '</button>' +
        '<button type="button" data-mdist="v" title="' + L('Одинаковые промежутки между элементами по вертикали (нужно 3+)', 'Equal vertical gaps between elements (3+ required)') + '">' + L('⇳ равные промежутки в столбец', '⇳ equal gaps in a column') + '</button></div>' +
        '<div class="phint">' + L('Выравнивание — по общему прямоугольнику выбранных элементов (вложенные в выбранные считаются вместе с родителем). Снять элемент с выделения — <b>Shift+клик</b> или <b>Ctrl+клик</b>.', 'Alignment uses the common bounding box of the selected elements (nested elements count with their parent). To deselect an element — <b>Shift+click</b> or <b>Ctrl+click</b>.') + '</div>';
      return;
    }
    const el = els[0], cs = frameWin.getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const docX = Math.round(r.left + frameWin.scrollX), docY = Math.round(r.top + frameWin.scrollY);
    const W = Math.round(r.width), H = Math.round(r.height);
    const leaf = el.children.length === 0;
    const dirty = orig.has(el);
    const id = el.id ? '#' + el.id : '';
    const cls = String(el.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean).slice(0, 3).map((c) => '.' + c).join('');
    const colHex = hexOf(cs.color) || '#000000';
    const bgHex = hexOf(cs.backgroundColor);
    const bgImg = cs.backgroundImage && cs.backgroundImage !== 'none';
    const fs = Math.round((parseFloat(cs.fontSize) || 16) * 10) / 10;
    const fwCur = String(cs.fontWeight || '400');
    const fwOpts = ['300', '400', '500', '600', '700', '800'];
    if (!fwOpts.includes(fwCur)) fwOpts.push(fwCur); fwOpts.sort((a, b) => (+a) - (+b));
    const al = alignOf(cs);
    const va = valignOf(el, cs);
    const rad = Math.round(parseFloat(cs.borderTopLeftRadius) || 0);
    const bw = Math.round((parseFloat(cs.borderTopWidth) || 0) * 10) / 10;
    const bcHex = hexOf(cs.borderTopColor) || '#d6d1c7';
    const op = Math.round((parseFloat(cs.opacity) || 1) * 100) / 100;
    const hasShadow = !!(cs.boxShadow && cs.boxShadow !== 'none');
    const textVal = leaf ? (el.textContent || '') : (el.innerText || '');
    // поля «Содержимое» зависят от типа элемента
    const tag = el.tagName;
    const isImg = tag === 'IMG';
    const isInput = tag === 'INPUT';
    const isTextarea = tag === 'TEXTAREA';
    const isSelect = tag === 'SELECT';
    const inputType = isInput ? String(el.getAttribute('type') || 'text').toLowerCase() : '';
    const isCheck = isInput && (inputType === 'checkbox' || inputType === 'radio');
    let contentFields = '';
    if (isImg) {
      const altVal = String(el.getAttribute('alt') || '');
      const srcVal = String(el.getAttribute('src') || '');
      const isData = /^data:/i.test(srcVal);
      const srcKb = Math.max(1, Math.round(srcVal.length / 1024));
      contentFields =
        '<div class="frow"><label>' + L('Подпись (alt) ', 'Alt text ') + info('imgAlt') + '</label><input class="inp" id="pAlt" type="text" value="' + esc(altVal) + '" placeholder="—"></div>' +
        '<div class="frow"><label>' + L('Картинка (URL или data:) ', 'Image (URL or data:) ') + info('imgSrc') + '</label><textarea class="inp" id="pSrc" rows="2" spellcheck="false" placeholder="' + esc(isData ? L('Встроенная картинка (' + srcKb + ' КБ). Вставь новую ссылку, чтобы заменить', 'Embedded image (' + srcKb + ' KB). Paste a new link to replace it') : L('Ссылка https://… или data:image/…', 'Link https://… or data:image/…')) + '">' + (isData ? '' : esc(srcVal)) + '</textarea>' +
        (isData ? '<div class="p-note">' + L('Встроенная картинка (' + srcKb + ' КБ). Вставь новую ссылку, чтобы заменить.', 'Embedded image (' + srcKb + ' KB). Paste a new link to replace it.') + '</div>' : '') + '</div>';
    } else if (isInput) {
      if (isCheck) {
        contentFields = '<label class="chk"><input type="checkbox" id="pChecked"' + ((el.hasAttribute('checked') || el.checked) ? ' checked' : '') + '><span>' + L('Отмечен ', 'Checked ') + info('fChecked') + '</span></label>' +
          '<div class="p-note">' + L('Это поле-флажок (' + esc(inputType) + '). Подпись рядом с ним — соседний элемент страницы.', 'This is a checkbox (' + esc(inputType) + '). The label next to it is a neighboring page element.') + '</div>';
      } else {
        contentFields = '<div class="frow"><label>' + L('Подсказка внутри поля ', 'Placeholder text ') + info('placeholder') + '</label><input class="inp" id="pPlaceholder" type="text" value="' + esc(el.getAttribute('placeholder') || '') + '" placeholder="' + L('Введите текст…', 'Enter text…') + '"></div>' +
          '<div class="p-note">' + L('Введённый пользователем текст — это значение поля, в HTML-разметке оно не хранится.', 'Text typed by the user is the field value; it is not stored in the HTML markup.') + '</div>';
      }
    } else if (isSelect) {
      const optsText = [...el.options].map((o) => o.textContent).join('\n');
      const curVal = [...el.options].some((o) => o.selected) ? el.value : '';
      contentFields =
        '<div class="frow"><label>' + L('Выбранный вариант ', 'Selected option ') + info('fValue') + '</label><input class="inp" id="pSelVal" type="text" value="' + esc(curVal) + '" placeholder="' + L('пусто — первый пункт', 'empty — first option') + '"></div>' +
        '<div class="frow"><label>' + L('Варианты (по одному в строке) ', 'Options (one per line) ') + info('fOptions') + '</label><textarea class="inp" id="pSelOpts" rows="3">' + esc(optsText) + '</textarea></div>';
    } else {
      contentFields =
        '<div class="frow"><label>' + L('Текст ', 'Text ') + info('fText') + '</label><textarea class="inp" id="pText" rows="3"' + (leaf ? '' : ' disabled') + '>' + esc(textVal) + '</textarea>' +
        (leaf ? '' : '<div class="p-note">' + L('У элемента есть вложенные элементы — текст правь двойным кликом прямо на странице.', 'This element has nested elements — edit its text by double-clicking it on the page.') + '</div>') + '</div>';
      if (isTextarea) {
        contentFields += '<div class="frow"><label>' + L('Подсказка внутри поля ', 'Placeholder text ') + info('placeholder') + '</label><input class="inp" id="pPlaceholder" type="text" value="' + esc(el.getAttribute('placeholder') || '') + '" placeholder="' + L('Введите текст…', 'Enter text…') + '"></div>';
      }
    }

    propsEl.innerHTML =
      '<div class="p-sec">' + L('Элемент', 'Element') + '</div>' +
      '<div class="sel-info"><b>' + esc('<' + el.tagName.toLowerCase() + '>') + '</b><span class="cls">' + esc(id + cls) + '</span>' + (dirty ? '<span class="p-badge">' + L('изменён', 'edited') + '</span>' : '') + '</div>' +

      '<div class="p-sec">' + L('Содержимое ', 'Content ') + info('content') + '</div>' +
      contentFields +
      '<div class="frow"><label>' + L('Цвет текста ', 'Text color ') + info('colorText') + '</label><div class="cf"><input type="color" id="pColor" value="' + colHex + '"><input type="text" class="inp hex" id="pColorHex" value="' + colHex + '" spellcheck="false"></div></div>' +

      '<div class="p-sec">' + L('Шрифт и выравнивание ', 'Font and alignment ') + info('textSec') + '</div>' +
      '<div class="grid2"><div class="frow"><label>font-size, px ' + info('fontSize') + '</label><input type="number" class="inp" id="pFs" step="0.5" min="4" value="' + fs + '"></div>' +
      '<div class="frow"><label>font-weight ' + info('fontWeight') + '</label><select class="inp" id="pFw">' + fwOpts.map((w) => '<option value="' + w + '"' + (w === fwCur ? ' selected' : '') + '>' + w + '</option>').join('') + '</select></div></div>' +
      '<div class="frow"><label>' + L('Выравнивание текста ', 'Text alignment ') + info('textAlign') + '</label>' +
      '<div class="aln" id="pAln" role="group" aria-label="' + L('По горизонтали', 'Horizontal') + '">' +
      '<button type="button" data-align="left"' + (al === 'left' ? ' class="on"' : '') + '>' + L('Слева', 'Left') + '</button>' +
      '<button type="button" data-align="center"' + (al === 'center' ? ' class="on"' : '') + '>' + L('Центр', 'Center') + '</button>' +
      '<button type="button" data-align="right"' + (al === 'right' ? ' class="on"' : '') + '>' + L('Справа', 'Right') + '</button></div>' +
      '<div class="aln" id="pValn" role="group" aria-label="' + L('По вертикали', 'Vertical') + '">' +
      '<button type="button" data-valign="top"' + (va === 'top' ? ' class="on"' : '') + ' title="' + L('Прижать текст к верху элемента', 'Align text to the top of the element') + '">' + L('Сверху', 'Top') + '</button>' +
      '<button type="button" data-valign="middle"' + (va === 'middle' ? ' class="on"' : '') + ' title="' + L('Поставить текст по центру по вертикали', 'Center text vertically') + '">' + L('По центру', 'Middle') + '</button>' +
      '<button type="button" data-valign="bottom"' + (va === 'bottom' ? ' class="on"' : '') + ' title="' + L('Прижать текст к низу элемента', 'Align text to the bottom of the element') + '">' + L('Снизу', 'Bottom') + '</button></div></div>' +

      '<div class="p-sec">' + L('Фон и рамка ', 'Background and border ') + info('bgSec') + '</div>' +
      '<div class="frow"><label>' + L('Заливка ', 'Fill ') + info('fill') + '</label><div class="cf"><input type="color" id="pBg" value="' + (bgHex || '#ffffff') + '"><input type="text" class="inp hex" id="pBgHex" value="' + (bgHex || L('нет', 'none')) + '" spellcheck="false" title="' + L('hex или «нет»', 'hex or “none”') + '"><button type="button" class="clearbtn" id="pBgClear" title="' + L('Без заливки', 'No fill') + '">∅</button></div>' +
      (bgImg ? '<div class="p-note">' + L('У элемента фон-градиент или картинка — заливка меняет только цвет под ним.', 'This element has a gradient or image background — the fill only changes the color underneath.') + '</div>' : '') + '</div>' +
      '<div class="grid2"><div class="frow"><label>' + L('Скругление, px ', 'Corner radius, px ') + info('radius') + '</label><input type="number" class="inp" id="pRad" min="0" step="1" value="' + rad + '"></div>' +
      '<div class="frow"><label>' + L('Толщина рамки, px ', 'Border width, px ') + info('borderW') + '</label><input type="number" class="inp" id="pBw" min="0" step="0.5" value="' + bw + '"></div></div>' +
      '<div class="frow"><label>' + L('Цвет рамки ', 'Border color ') + info('borderColor') + '</label><div class="cf"><input type="color" id="pBc" value="' + bcHex + '"><input type="text" class="inp hex" id="pBcHex" value="' + bcHex + '" spellcheck="false"></div></div>' +
      '<label class="chk"><input type="checkbox" id="pShadow"' + (hasShadow ? ' checked' : '') + '><span>' + L('Тень ', 'Shadow ') + info('shadow') + '</span></label>' +

      '<div class="p-sec">' + L('Положение и размер ', 'Position and size ') + info('pos') + '</div>' +
      '<div class="grid2" style="grid-template-columns:repeat(4,1fr);gap:6px">' +
      '<div class="frow"><label>X ' + info('x') + '</label><input type="number" class="inp" id="pX" value="' + docX + '"></div>' +
      '<div class="frow"><label>Y ' + info('y') + '</label><input type="number" class="inp" id="pY" value="' + docY + '"></div>' +
      '<div class="frow"><label>' + L('Ш ', 'W ') + info('w') + '</label><input type="number" class="inp" id="pW" min="1" value="' + W + '"></div>' +
      '<div class="frow"><label>' + L('В ', 'H ') + info('h') + '</label><input type="number" class="inp" id="pH" min="1" value="' + H + '"></div></div>' +
      '<div class="frow"><label>' + L('Прозрачность (0–1) ', 'Opacity (0–1) ') + info('opacity') + '</label><input type="number" class="inp" id="pOp" min="0" max="1" step="0.05" value="' + op + '"></div>' +
      '<div class="p-actions"><button type="button" class="tbtn" id="pReset" title="' + L('Вернуть элементу исходный вид', 'Restore the element to its original look') + '" ' + (dirty ? '' : 'disabled') + '>' + L('Сбросить правки ', 'Reset edits ') + info('reset') + '</button></div>';
  }

  function onPropsClick(e) {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.malign) { alignSelection(b.dataset.malign); return; }
    if (b.dataset.mdist) { distributeSelection(b.dataset.mdist); return; }
    const el = one(); if (!el) return;
    if (b.dataset.align) { applyStyleProp('align', b.dataset.align); return; }
    if (b.dataset.valign) { applyVerticalAlign(b.dataset.valign); return; }
    if (b.id === 'pBgClear') { applyStyleProp('bg', 'transparent'); return; }
    if (b.id === 'pReset') { resetElement(el); return; }
  }
  function onPropsInput(e) {
    const t = e.target;
    if (t.id === 'pColor' && $('#pColorHex')) $('#pColorHex').value = t.value;
    else if (t.id === 'pBg' && $('#pBgHex')) $('#pBgHex').value = t.value;
    else if (t.id === 'pBc' && $('#pBcHex')) $('#pBcHex').value = t.value;
  }
  function onPropsChange(e) {
    const t = e.target; const el = one();
    if (!el || !t.id) return;
    const v = t.value;
    switch (t.id) {
      case 'pText': if (el.children.length === 0) applyText(el, v); break;
      case 'pAlt': attrOp(el, 'alt', String(v).trim() === '' ? null : v); break;
      case 'pSrc': { const s = String(v).trim(); attrOp(el, 'src', s === '' ? null : s); break; }
      case 'pPlaceholder': attrOp(el, 'placeholder', v === '' ? null : v); break;
      case 'pChecked': { const on = !!t.checked; el.checked = on; attrOp(el, 'checked', on ? '' : null); break; }
      case 'pSelVal': applySelectValue(el, String(v).trim()); break;
      case 'pSelOpts': {
        const lines = String(v).split('\n').map((s) => s.trim()).filter(Boolean);
        if (!lines.length) { toast(L('Нужен хотя бы один вариант', 'At least one option is required')); renderProps(); return; }
        applySelectOptions(el, lines);
        break;
      }
      case 'pColor': applyStyleProp('color', v); break;
      case 'pColorHex': { const h = normHex(v); if (!h) { renderProps(); return; } applyStyleProp('color', h); break; }
      case 'pFs': { const n = parseFloat(String(v).replace(',', '.')); if (isFinite(n) && n >= 4) applyStyleProp('fs', n); else renderProps(); break; }
      case 'pFw': applyStyleProp('fw', v); break;
      case 'pBg': applyStyleProp('bg', v); break;
      case 'pBgHex': {
        const s = String(v).trim().toLowerCase();
        if (s === 'нет' || s === 'no' || s === 'none' || s === 'transparent' || s === '') applyStyleProp('bg', 'transparent');
        else { const h = normHex(v); if (!h) { renderProps(); return; } applyStyleProp('bg', h); }
        break;
      }
      case 'pRad': { const n = parseFloat(String(v).replace(',', '.')); if (isFinite(n) && n >= 0) applyStyleProp('radius', n); else renderProps(); break; }
      case 'pBw': { const n = parseFloat(String(v).replace(',', '.')); if (isFinite(n) && n >= 0) applyStyleProp('bw', n); else renderProps(); break; }
      case 'pBc': applyStyleProp('bc', v); break;
      case 'pBcHex': { const h = normHex(v); if (!h) { renderProps(); return; } applyStyleProp('bc', h); break; }
      case 'pShadow': applyStyleProp('shadow', !!t.checked); break;
      case 'pOp': { const n = parseFloat(String(v).replace(',', '.')); if (isFinite(n)) applyStyleProp('op', Math.round(clamp(n, 0, 1) * 100) / 100); else renderProps(); break; }
      case 'pX': applyPos('x', parseFloat(v)); break;
      case 'pY': applyPos('y', parseFloat(v)); break;
      case 'pW': applyPos('w', parseFloat(v)); break;
      case 'pH': applyPos('h', parseFloat(v)); break;
    }
  }

  // ======================= режим, клавиши, подсказки =======================
  function setMode(m) {
    mode = m === 'edit' ? 'edit' : 'view';
    document.querySelectorAll('#modeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
    if (mode !== 'edit') {
      if (editingText) finishTextEdit(false);
      drag = null; stopTick();
      hoverBox.hidden = true; selBox.hidden = true; multiBox.hidden = true;
      overlay.hidden = true;
      overlay.classList.remove('text-editing', 'panning');
      frameWrap.classList.remove('editing');
    } else if (frameDoc) {
      overlay.hidden = false; frameWrap.classList.add('editing');
      startTick();
      updateBox();
    } else {
      overlay.hidden = true; frameWrap.classList.remove('editing');
    }
    renderProps(); renderLayers(); syncTop();
  }
  function inTypingTarget(t) {
    if (!t || t.nodeType !== 1) return false;
    const tag = t.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable === true;
  }
  function onKey(e) {
    if (editingText) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finishTextEdit(true); }
      else if (e.key === 'Enter' && !e.shiftKey && !MULTILINE.has(editingText.el.tagName)) { e.preventDefault(); editingText.el.blur(); }
      return;
    }
    if (umodalPending) {
      if (e.key === 'Escape') { e.preventDefault(); closeUnsavedDialog(); }
      return;
    }
    if (vmodal && !vmodal.hidden) {
      if (e.key === 'Escape') { e.preventDefault(); closeVersions(); }
      return;
    }
    if (cmodalOpen) {
      if (e.key === 'Escape') { e.preventDefault(); closeCommentModal(); }
      else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveComment(); }
      return;
    }
    if (!fmodal.hidden) {
      if (e.key === 'Escape') { e.preventDefault(); closeModal(); }
      return;
    }
    if (infoPop && e.key === 'Escape') { e.preventDefault(); closeInfo(); return; }
    if (e.key === 'Escape' && infoPop) { closeInfo(); return; }
    // Ctrl+Z и т.п. на русской раскладке: e.key там «я», «н», «ф»…, поэтому смотрим и на e.code
    const code = e.code || '';
    const k = String(e.key || '').toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    // Ctrl+S в Markdown — сохранить в оригинал (в т.ч. когда курсор в поле исходника)
    if (isMd() && mod && (code === 'KeyS' || k === 's' || k === 'ы' || k === 'і')) { e.preventDefault(); saveOriginal(); return; }
    const t = (e.target && e.target.nodeType === 1) ? e.target : null;
    if (inTypingTarget(t)) {
      if (e.key === 'Escape' && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) { try { t.blur(); } catch {} }
      return;
    }
    if (mode !== 'edit' || !frameDoc) return;
    const isKey = (letter) => code === 'Key' + letter.toUpperCase() || k === letter;
    if (mod && isKey('z')) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
    else if (mod && isKey('y')) { e.preventDefault(); redo(); }
    else if (mod && isKey('a')) { e.preventDefault(); selectAllVisible(); }
    else if (mod && isKey('d')) { if (selection.size) { e.preventDefault(); duplicateSelection(); } }
    else if (mod && isKey('c')) { if (selection.size) copySelection(); }
    else if (mod && isKey('v')) { if (clipboard) { e.preventDefault(); pasteClipboard(); } }
    else if (e.key === 'Delete' || e.key === 'Backspace') { if (selection.size) { e.preventDefault(); deleteSelection(); } }
    else if (e.key === 'Escape') { if (selection.size) clearSel(); }
    else if ((e.key || '').startsWith('Arrow') && selection.size) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      nudge(dx, dy);
    }
  }
  function toast(text, ms = 2600) {
    if (!toastEl) return;
    toastEl.textContent = text;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
  }
  function closeInfo() {
    if (infoAnchor) infoAnchor.classList.remove('on');
    infoPop = null; infoAnchor = null;
    if (infopop) { infopop.hidden = true; infopop.innerHTML = ''; }
  }
  function openInfo(anchor, key) {
    const text = L(HELP[key], HELP_EN[key] || HELP[key]);
    if (!infopop || !text) return;
    if (infoPop === key && infoAnchor === anchor) { closeInfo(); return; }
    closeInfo();
    infoPop = key; infoAnchor = anchor;
    infopop.innerHTML = text;
    infopop.style.visibility = 'hidden';
    infopop.style.left = '0px';
    infopop.style.top = '0px';
    infopop.hidden = false;
    anchor.classList.add('on');
    const r = anchor.getBoundingClientRect();
    const pr = infopop.getBoundingClientRect();
    let left = r.left + r.width / 2 - pr.width / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - pr.width - 8));
    let top = r.bottom + 8;
    if (top + pr.height > window.innerHeight - 8) top = Math.max(8, r.top - pr.height - 8);
    infopop.style.left = Math.round(left) + 'px';
    infopop.style.top = Math.round(top) + 'px';
    infopop.style.visibility = '';
  }

  // выпадающее меню «Сохранить»: в оригинал / скачать HTML / скачать JSON
  function openSaveMenu() {
    if (!saveMenu || !btnSave || btnSave.disabled) return;
    closePalPop();
    saveMenu.hidden = false;
    btnSave.classList.add('on');
    btnSave.setAttribute('aria-expanded', 'true');
  }
  function closeSaveMenu() {
    if (!saveMenu || saveMenu.hidden) return;
    saveMenu.hidden = true;
    if (btnSave) { btnSave.classList.remove('on'); btnSave.setAttribute('aria-expanded', 'false'); }
  }
  function toggleSaveMenu() { if (!saveMenu) return; if (saveMenu.hidden) openSaveMenu(); else closeSaveMenu(); }

  // цвет интерфейса (тема): синий (по умолчанию), зелёный, фиолетовый, красный, оранжевый
  const THEMES = [
    { id: 'green', name: 'Зелёный', nameEn: 'Green' },
    { id: 'blue', name: 'Синий', nameEn: 'Blue' },
    { id: 'purple', name: 'Фиолетовый', nameEn: 'Purple' },
    { id: 'red', name: 'Красный', nameEn: 'Red' },
    { id: 'orange', name: 'Оранжевый', nameEn: 'Orange' },
  ];
  const THEME_KEY = 'live_ui_theme';
  function themeStored() {
    try { const t = localStorage.getItem(THEME_KEY); if (t && THEMES.some((x) => x.id === t)) return t; } catch {}
    return 'blue';
  }
  function applyTheme(id, save) {
    if (!THEMES.some((x) => x.id === id)) id = 'blue';
    document.documentElement.setAttribute('data-theme', id);
    const t = THEMES.find((x) => x.id === id);
    const cur = $('#palCurrent'); if (cur) cur.textContent = L(t.name, t.nameEn);
    $$('.pswatch').forEach((b) => { const on = b.dataset.theme === id; b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); });
    if (save) { try { localStorage.setItem(THEME_KEY, id); } catch {} }
  }
  function openPalPop() {
    if (!palPop || !btnPalette) return;
    closeSaveMenu();
    palPop.hidden = false;
    btnPalette.classList.add('on');
    btnPalette.setAttribute('aria-expanded', 'true');
  }
  function closePalPop() {
    if (!palPop || palPop.hidden) return;
    palPop.hidden = true;
    if (btnPalette) { btnPalette.classList.remove('on'); btnPalette.setAttribute('aria-expanded', 'false'); }
  }
  function togglePalPop() { if (!palPop) return; if (palPop.hidden) openPalPop(); else closePalPop(); }

  function syncTop() {
    const md = isMd();
    const has = !!frameDoc && !md;
    const any = has || md;
    modeSeg.hidden = !any;
    deviceSeg.hidden = !has;
    zoombar.hidden = !has;
    if (btnSave) btnSave.disabled = !any;
    if (!any) closeSaveMenu();
    btnExport.disabled = !any;
    btnExportJson.disabled = !has;
    if (btnVersions) btnVersions.disabled = !any;
    btnPolish.disabled = !has;
    btnSelectAll.disabled = !has;
    btnUndo.disabled = md || !history.length;
    btnRedo.disabled = md || !future.length;
    const canReset = !!has && !!page && !!page.saved;
    if (btnResetAll) btnResetAll.disabled = !canReset;
    if (btnResetMenu) btnResetMenu.disabled = !canReset;
    if (btnSaveOrig) btnSaveOrig.disabled = md ? false : !canReset;
    frameWrap.classList.toggle('editing', !md && mode === 'edit' && has);
    if (!has && btnComment) btnComment.disabled = true;
    updateActbar();
  }
  function exportHtml() {
    if (!frameDoc) return;
    if (editingText) finishTextEdit(false);
    const html = '<!doctype html>\n' + frameDoc.documentElement.outerHTML;
    download((pageInfo && pageInfo.baseName ? pageInfo.baseName : 'page') + '.edited.html', html, 'text/html');
  }
  function exportJson() {
    if (!frameDoc || !page) return;
    if (editingText) finishTextEdit(false);
    const html = '<!doctype html>\n' + frameDoc.documentElement.outerHTML;
    const obj = {
      name: page.name, path: page.path, rev: page.rev, exportedAt: new Date().toISOString(),
      stateFile: 'data/state/' + page.id + '.html', html,
    };
    download((pageInfo && pageInfo.baseName ? pageInfo.baseName : 'page') + '.live.json', JSON.stringify(obj, null, 2) + '\n', 'application/json');
  }
  function download(name, text, mime) {
    const blob = new Blob([text], { type: mime });
    const u = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = u; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => { try { URL.revokeObjectURL(u); } catch {} }, 1500);
  }

  // ======================= Markdown: отрисовка, редактор, сохранение =======================
  function mdInline(s) {
    const codes = [];
    s = String(s).replace(/`([^`]+)`/g, (m, c) => { codes.push(c); return '\u0000' + (codes.length - 1) + '\u0000'; });
    s = esc(s);
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, text, href) => {
      const url = href.replace(/&amp;/g, '&');
      if (!/^(https?:|mailto:|#|\/|\.)/i.test(url)) return text;
      return '<a href="' + href + '" target="_blank" rel="noopener">' + text + '</a>';
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    s = s.replace(/\u0000(\d+)\u0000/g, (m, i) => '<code>' + esc(codes[+i]) + '</code>');
    return s;
  }
  function mdIsSep(l) { return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l) && l.indexOf('-') >= 0; }
  function mdSplitRow(l) {
    let t = l.trim();
    if (t.charAt(0) === '|') t = t.slice(1);
    if (t.slice(-1) === '|') t = t.slice(0, -1);
    return t.split('|').map((c) => c.trim());
  }
  function mdToHtml(src) {
    const lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
    let out = '', i = 0, m;
    while (i < lines.length) {
      const line = lines[i];
      if (/^\s*$/.test(line)) { i++; continue; }
      if (/^\s*```/.test(line)) {
        const buf = []; i++;
        while (i < lines.length && !/^\s*```/.test(lines[i])) { buf.push(lines[i]); i++; }
        i++;
        out += '<pre><code>' + esc(buf.join('\n')) + '</code></pre>';
        continue;
      }
      m = /^(#{1,6})\s+(.*)$/.exec(line);
      if (m) { const lv = m[1].length; out += '<h' + lv + '>' + mdInline(m[2].replace(/\s+#+\s*$/, '')) + '</h' + lv + '>'; i++; continue; }
      if (/^\s*([-*_])\s*(\1\s*){2,}$/.test(line)) { out += '<hr>'; i++; continue; }
      if (/^\s*\|/.test(line) && i + 1 < lines.length && mdIsSep(lines[i + 1])) {
        const head = mdSplitRow(line); i += 2; let body = '';
        while (i < lines.length && /^\s*\|/.test(lines[i])) {
          const cells = mdSplitRow(lines[i]);
          body += '<tr>' + head.map((_, k) => '<td>' + mdInline(cells[k] || '') + '</td>').join('') + '</tr>';
          i++;
        }
        out += '<table><thead><tr>' + head.map((c) => '<th>' + mdInline(c) + '</th>').join('') + '</tr></thead><tbody>' + body + '</tbody></table>';
        continue;
      }
      if (/^\s*>\s?/.test(line)) {
        const qb = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) { qb.push(lines[i].replace(/^\s*>\s?/, '')); i++; }
        out += '<blockquote>' + qb.map(mdInline).join('<br>') + '</blockquote>';
        continue;
      }
      if (/^\s*([-*+]|\d+\.)\s+/.test(line)) {
        const ordered = /^\s*\d+\.\s+/.test(line); let items = '';
        while (i < lines.length && /^\s*([-*+]|\d+\.)\s+/.test(lines[i]) && /^\s*\d+\.\s+/.test(lines[i]) === ordered) {
          items += '<li>' + mdInline(lines[i].replace(/^\s*([-*+]|\d+\.)\s+/, '')) + '</li>'; i++;
        }
        out += ordered ? '<ol>' + items + '</ol>' : '<ul>' + items + '</ul>';
        continue;
      }
      const pb = [];
      while (i < lines.length && !/^\s*$/.test(lines[i]) && !/^\s*(```|#{1,6}\s|>|\||([-*+]|\d+\.)\s)/.test(lines[i])) { pb.push(lines[i]); i++; }
      if (!pb.length) { pb.push(line); i++; }
      out += '<p>' + pb.map(mdInline).join('<br>') + '</p>';
    }
    return out;
  }

  function renderMd() { if (mdOut) mdOut.innerHTML = mdToHtml(mdSrc.value); }
  function onMdInput() {
    renderMd();
    setMdDirty(mdSrc.value !== mdClean);
  }
  function setMdDirty(v) {
    mdDirty = !!v;
    updateConnStatus();
  }
  function setMdMode(m) {
    if (!isMd()) return;
    mdMode = m === 'view' ? 'view' : 'edit';
    if (mdStage) mdStage.classList.toggle('view', mdMode === 'view');
    $$('#modeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.mode === mdMode));
    if (prevHint) prevHint.textContent = mdMode === 'view' ? '' : L('обновляется по мере ввода', 'updates as you type');
    if (mdMode === 'edit') requestAnimationFrame(resyncMd);
  }
  // синхронная прокрутка: колонка, в которой крутит пользователь, задаёт пропорцию для второй
  function syncMdTo(src, dst) {
    const sm = src.scrollHeight - src.clientHeight;
    const r = sm > 0 ? src.scrollTop / sm : 0;
    const dm = dst.scrollHeight - dst.clientHeight;
    if (dm > 0) dst.scrollTop = r * dm;
  }
  function bindMdSync(el, other) {
    ['wheel', 'pointerdown', 'touchstart'].forEach((ev) => el.addEventListener(ev, () => { mdActiveSrc = el; }, { passive: true }));
    el.addEventListener('keydown', () => { mdActiveSrc = el; });
    el.addEventListener('scroll', () => {
      if (mdActiveSrc && mdActiveSrc !== el) return;
      mdActiveSrc = el;
      syncMdTo(el, other);
    }, { passive: true });
  }
  function resyncMd() {
    const s = mdActiveSrc || mdSrc;
    syncMdTo(s, s === mdSrc ? mdPrev : mdSrc);
  }
  function mdWrapSel(before, after) {
    const s = mdSrc.selectionStart, e = mdSrc.selectionEnd, v = mdSrc.value;
    const sel = v.slice(s, e) || L('текст', 'text');
    mdSrc.value = v.slice(0, s) + before + sel + after + v.slice(e);
    mdSrc.focus();
    mdSrc.selectionStart = s + before.length; mdSrc.selectionEnd = s + before.length + sel.length;
    onMdInput();
  }
  function mdPrefixLines(prefix) {
    const v = mdSrc.value;
    const a = v.lastIndexOf('\n', mdSrc.selectionStart - 1) + 1;
    let b = v.indexOf('\n', mdSrc.selectionEnd); if (b < 0) b = v.length;
    const block = v.slice(a, b).split('\n').map((l) => prefix + l).join('\n');
    mdSrc.value = v.slice(0, a) + block + v.slice(b);
    mdSrc.focus(); mdSrc.selectionStart = a; mdSrc.selectionEnd = a + block.length;
    onMdInput();
  }
  function mdBaseName() { return (pageInfo && pageInfo.baseName) || (page && page.name ? page.name.replace(/\.[^.]+$/, '') : 'page'); }
  function mdExt() { const m = /\.[^.]+$/.exec((page && page.name) || ''); return m ? m[0] : '.md'; }
  function exportMd() {
    if (!isMd()) return;
    download(mdBaseName() + '.edited' + mdExt(), mdSrc.value, 'text/markdown');
  }
  async function saveMdOriginal() {
    if (!isMd() || mdSaving) return;
    const content = mdSrc.value;
    const ext = mdExt(), base = mdBaseName();
    const bakName = base + '.bak' + ext;
    const ok = window.confirm(L('Записать правки в исходный файл?\n\n' + page.path + '\n\nФайл будет заменён текущим текстом. Старая версия сохранится рядом как резервная копия (' + bakName + ').', 'Write changes to the original file?\n\n' + page.path + '\n\nThe file will be replaced with the current text. The old version will be kept next to it as a backup (' + bakName + ').'));
    if (!ok) return;
    mdSaving = true;
    try {
      const r = await fetch('/__live/md-save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: page.path, content, clientId }) });
      const j = await r.json();
      if (!j || !j.ok) {
        toast(origSaveError(j));
        return;
      }
      mdClean = content;
      setMdDirty(false);
      toast(L('Сохранено в оригинал ✓ Резервная копия: ', 'Saved to original ✓ Backup: ') + (j.backup || bakName), 3600);
    } catch (e) { toast(L('Нет связи с сервером', 'No connection to the server')); }
    finally { mdSaving = false; }
  }
  function origSaveError(j) {
    if (j && j.error === 'no-file') return L('Исходный файл не найден на диске', 'Source file not found on disk');
    if (j && j.error === 'backup') return L('Не удалось сделать резервную копию', 'Could not create a backup');
    return L('Не удалось сохранить в оригинал', 'Could not save to the original');
  }
  // Заголовки/подсказки кнопок режима и меню «Сохранить» (зависят от языка и от HTML/MD)
  function applyModeTexts() {
    const mv = modeSeg.querySelector('button[data-mode="view"]'), me = modeSeg.querySelector('button[data-mode="edit"]');
    if (isMd()) {
      const nm = (pageInfo && pageInfo.name) || (page && page.name) || '';
      const base = mdBaseName(), ext = mdExt();
      if (mv) mv.title = L('Только отрисованный документ', 'Rendered document only');
      if (me) me.title = L('Слева исходник Markdown, справа живой предпросмотр', 'Markdown source on the left, live preview on the right');
      if (statusEl) statusEl.title = L('Состояние', 'Status');
      if (btnSave) btnSave.title = L('Сохранить: в оригинал (с резервной копией .bak) или скачать .md', 'Save: to original (with a .bak backup) or download .md');
      if (saveOrigDesc) saveOrigDesc.innerHTML = L('Записать правки в ' + esc(nm) + '; один раз рядом создастся резервная копия ' + esc(base + '.bak' + ext), 'Write changes to ' + esc(nm) + '; a backup ' + esc(base + '.bak' + ext) + ' will be created next to it once');
      if (saveExportTitle) saveExportTitle.textContent = L('Скачать .md', 'Download .md');
      if (saveExportDesc) saveExportDesc.textContent = L('Копия исходника с правками — файл ' + base + '.edited' + ext, 'Copy of the source with changes — file ' + base + '.edited' + ext);
    } else {
      if (mv) mv.title = L('Страница работает как в обычном браузере', 'The page works like in a regular browser');
      if (me) me.title = L('Двигать и править элементы прямо на странице', 'Move and edit elements right on the page');
      if (statusEl) statusEl.title = L('Правки автоматически сохраняются в черновик; оригинал файла меняется только кнопкой «Сохранить → В оригинал»', 'Changes are autosaved to a draft; the original file changes only via “Save → To original”');
      if (btnSave) btnSave.title = L('Сохранить: в оригинал (с резервной копией .bak) или скачать HTML / JSON', 'Save: to original (with a .bak backup) or download HTML / JSON');
      if (saveOrigDesc) saveOrigDesc.innerHTML = L('Записать правки из черновика в исходный файл; рядом останется резервная копия .bak', 'Write the draft changes into the source file; a .bak backup will stay next to it');
      if (saveExportTitle) saveExportTitle.textContent = L('Скачать HTML', 'Download HTML');
      if (saveExportDesc) saveExportDesc.textContent = L('Файл .edited.html с внесёнными правками', '.edited.html file with your changes');
    }
  }
  function exitMdMode() {
    if (docKind !== 'md' && !document.body.classList.contains('md-mode')) return;
    docKind = 'html';
    document.body.classList.remove('md-mode');
    if (mdStage) mdStage.hidden = true;
    mdDirty = false; mdClean = ''; mdSaving = false; mdActiveSrc = null; mdDrag = null;
    if (mdSplit) mdSplit.classList.remove('drag');
    if (mdSrcPane) mdSrcPane.style.width = '';
    document.body.style.userSelect = '';
    applyModeTexts();
  }
  function loadMdPage(info) {
    resetTracking();
    hideRestoreBar();
    closeVersions();
    closeCommentModal();
    closeSaveMenu(); closePalPop(); closeInfo();
    disconnectSSE();
    docKind = 'md';
    pageInfo = info;
    page = { id: '', path: info.path, name: info.name, url: '', rev: 0, saved: false };
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; }
    savingNow = false; saveSeq++; lastPushedHtml = '';
    comments = []; request = null; clientsCount = 1; connected = false;
    setPolishUI();
    frameDoc = null; frameWin = null; boundDoc = null;
    try { frame.src = 'about:blank'; } catch {}
    overlay.hidden = true; overlay.classList.remove('text-editing', 'panning');
    frameWrap.hidden = true; frameWrap.classList.remove('editing');
    stopTick();
    emptyEl.hidden = true;
    document.body.classList.add('md-mode');
    mdStage.hidden = false;
    fnameEl.textContent = info.name || ''; fnameEl.title = info.path || '';
    mdSrc.value = typeof info.content === 'string' ? info.content : '';
    mdClean = mdSrc.value; mdDirty = false; mdSaving = false; mdActiveSrc = null;
    renderMd();
    mdSrc.scrollTop = 0; mdPrev.scrollTop = 0;
    if (mdSrcPane) mdSrcPane.style.width = '';
    mode = 'view';   // html-оверлей в md-режиме не используется
    applyModeTexts();
    setMdMode('edit');
    syncTop(); renderProps(); renderLayers();
    try { mdSrc.focus(); mdSrc.setSelectionRange(0, 0); } catch {}
    updateConnStatus();
  }

  // ======================= синхронизация: сохранение, окна, агент, замечания =======================
  function setStatus(text, cls) {
    if (!statusEl) return;
    statusEl.classList.remove('ok', 'saving', 'dirty', 'err');
    if (cls) statusEl.classList.add(cls);
    if (statusTextEl) statusTextEl.textContent = text;
  }
  function updateConnStatus() {
    if (!page) { setStatus(L('Страница не открыта', 'No page open')); return; }
    if (isMd()) { setStatus(mdDirty ? L('Есть правки', 'Unsaved changes') : L('Сохранено ✓', 'Saved ✓'), mdDirty ? 'dirty' : 'ok'); return; }
    if (!connected) { setStatus(L('Нет связи — переподключаюсь…', 'No connection — reconnecting…'), 'err'); return; }
    // «Оригинал» — страница совпадает с файлом на диске; «Черновик ✓» — правки лежат в data/state (оригинал не тронут)
    const base = savingNow ? L('Сохраняю…', 'Saving…') : page.saved ? L('Черновик ✓', 'Draft ✓') : L('Оригинал', 'Original');
    setStatus(base + L(' · окон: ', ' · windows: ') + clientsCount, savingNow ? 'saving' : 'ok');
  }
  // автосохранение после любой правки (с паузой, чтобы серия движений ушла одним запросом)
  function persist() {
    if (!page || !frameDoc) return;
    if (restoreBar && !restoreBar.hidden) hideRestoreBar();   // пользователь продолжил с черновиком
    savingNow = true;
    updateConnStatus();
    if (saveTimer) return;
    saveTimer = setTimeout(() => { saveTimer = 0; pushState(); }, 260);
  }
  async function pushState() {
    if (!page) return;
    if (editingText) { saveTimer = setTimeout(() => { saveTimer = 0; pushState(); }, 300); return; }
    if (!frameDoc || frameDoc !== boundDoc) { savingNow = false; updateConnStatus(); return; }
    const html = '<!doctype html>\n' + frameDoc.documentElement.outerHTML;
    if (html === lastPushedHtml) { savingNow = false; updateConnStatus(); return; }
    const seq = ++saveSeq;
    try {
      const r = await fetch('/__live/state', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ page: page.id, path: page.path, name: page.name, html, clientId }),
      });
      const j = await r.json();
      if (seq !== saveSeq) return;   // уже ушло более свежее сохранение
      if (j && j.ok) {
        savingNow = false;
        lastPushedHtml = html;
        page.saved = true;
        if (typeof j.rev === 'number') {
          if (j.rev > page.rev) page.rev = j.rev;
          if (j.rev > lastRev) lastRev = j.rev;
        }
        updateConnStatus();
        syncTop();
      } else { savingNow = false; setStatus(L('Не удалось сохранить', 'Could not save'), 'err'); }
    } catch (e) { savingNow = false; connected = false; updateConnStatus(); }
  }
  // «Сохранить в оригинал»: записать текущую страницу в исходный файл (сервер делает резервную копию .bak)
  async function saveOriginal() {
    if (isMd()) return saveMdOriginal();
    if (!page || !frameDoc || !page.saved) return;
    if (editingText) finishTextEdit(false);
    const html = '<!doctype html>\n' + frameDoc.documentElement.outerHTML;
    const ext = (/\.[^.]+$/.exec(page.name) || [''])[0];
    const base = pageInfo && pageInfo.baseName ? pageInfo.baseName : 'page';
    const bakName = base + '.bak' + ext;
    const ok = window.confirm(L('Записать правки в исходный файл?\n\n' + page.path + '\n\nФайл будет заменён текущей версией страницы. Старая версия сохранится рядом как резервная копия (' + bakName + ').', 'Write changes to the original file?\n\n' + page.path + '\n\nThe file will be replaced with the current page. The old version will be kept next to it as a backup (' + bakName + ').'));
    if (!ok) return;
    try {
      const r = await fetch('/__live/state-commit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ page: page.id, path: page.path, name: page.name, html, clientId }) });
      const j = await r.json();
      if (!j || !j.ok) {
        toast(origSaveError(j));
        return;
      }
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; }
      savingNow = false; saveSeq++; lastPushedHtml = html;
      page.rev = Math.max(page.rev, j.rev || 0); lastRev = page.rev;
      page.saved = false;
      hideRestoreBar();
      history = []; future = [];
      const sep = page.url.indexOf('?') >= 0 ? '&' : '?';
      frame.src = page.url + sep + 'rev=' + page.rev + '&from=save';
      toast(L('Сохранено в оригинал ✓ Резервная копия: ', 'Saved to original ✓ Backup: ') + (j.backup || bakName), 3600);
      syncTop(); updateConnStatus();
    } catch (e) { connected = false; updateConnStatus(); }
  }
  // записать текущие правки в оригинал без вопросов и без перезагрузки кадра
  // (кнопка «Сохранить в оригинал и открыть» в предупреждении о несохранённых правках); true — файл записан
  async function commitCurrentToOriginal() {
    if (!page) return false;
    if (isMd()) {
      if (!mdDirty) return true;
      const content = mdSrc.value;
      const ext = mdExt(), base = mdBaseName();
      const bakName = base + '.bak' + ext;
      try {
        const r = await fetch('/__live/md-save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: page.path, content, clientId }) });
        const j = await r.json().catch(() => null);
        if (!j || !j.ok) {
          toast(origSaveError(j));
          return false;
        }
        mdClean = content; setMdDirty(false);
        toast(L('Сохранено в оригинал ✓ Резервная копия: ', 'Saved to original ✓ Backup: ') + (j.backup || bakName), 3600);
        return true;
      } catch (e) { toast(L('Нет связи с сервером', 'No connection to the server')); return false; }
    }
    if (!frameDoc) return false;
    const html = '<!doctype html>\n' + frameDoc.documentElement.outerHTML;
    const ext = (/\.[^.]+$/.exec(page.name) || [''])[0];
    const base = pageInfo && pageInfo.baseName ? pageInfo.baseName : 'page';
    const bakName = base + '.bak' + ext;
    try {
      const r = await fetch('/__live/state-commit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ page: page.id, path: page.path, name: page.name, html, clientId }) });
      const j = await r.json().catch(() => null);
      if (!j || !j.ok) {
        toast(origSaveError(j));
        return false;
      }
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; }
      savingNow = false; saveSeq++; lastPushedHtml = html;
      page.rev = Math.max(page.rev, j.rev || 0); lastRev = page.rev;
      page.saved = false;
      history = []; future = [];
      toast(L('Сохранено в оригинал ✓ Резервная копия: ', 'Saved to original ✓ Backup: ') + (j.backup || bakName), 3600);
      syncTop(); updateConnStatus();
      return true;
    } catch (e) { connected = false; updateConnStatus(); toast(L('Нет связи с сервером', 'No connection to the server')); return false; }
  }
  // «Сбросить все правки»: удалить сохранённое состояние на сервере и перезагрузить страницу из оригинала
  async function resetAll() {
    if (!page || !frameDoc || !page.saved) return;
    const ok = window.confirm(L('Сбросить все правки?\n\nСтраница вернётся к оригиналу с диска, черновик правок будет удалён (его копия останется в «Версиях файла»).', 'Reset all edits?\n\nThe page will return to the original on disk and the draft will be deleted (a copy will remain in “File versions”).'));
    if (!ok) return;
    hideRestoreBar();
    if (editingText) finishTextEdit(true);
    try {
      const r = await fetch('/__live/state-reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ page: page.id, clientId }) });
      const j = await r.json();
      if (!j || !j.ok) { toast(L('Не удалось сбросить правки', 'Could not reset edits')); return; }
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; }
      savingNow = false; saveSeq++; lastPushedHtml = '';
      page.rev = Math.max(page.rev, j.rev || 0); lastRev = page.rev;
      page.saved = false;
      history = []; future = [];
      const sep = page.url.indexOf('?') >= 0 ? '&' : '?';
      frame.src = page.url + sep + 'rev=' + page.rev + '&from=reset';
      toast(L('Все правки сброшены — страница как в оригинале; копия черновика — в «Версиях файла»', 'All edits reset — the page is back to the original; a draft copy is in “File versions”'), 3400);
      syncTop(); updateConnStatus();
    } catch (e) { connected = false; updateConnStatus(); }
  }

  // ======================= журнал версий файла и сообщение о восстановлении =======================
  function fmtWhen(ts) {
    const d = new Date(+ts || 0);
    if (!ts || isNaN(d.getTime())) return '';
    const p = (n) => String(n).padStart(2, '0');
    return p(d.getDate()) + '.' + p(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  // сообщение о восстановлении черновика после запуска/обновления: «Продолжить с черновиком» или «Открыть оригинал»
  let restoreBarInfo = null;
  function hideRestoreBar() { restoreBarInfo = null; if (restoreBar) restoreBar.hidden = true; }
  function renderRestoreText() {
    if (!restoreText) return;
    const info = restoreBarInfo;
    if (!info) { restoreText.innerHTML = ''; return; }
    const when = info.updatedAt ? fmtWhen(info.updatedAt) : '';
    restoreText.innerHTML = L(
      'Восстановлен черновик файла <b>' + esc(info.name || '') + '</b>' + (when ? ' (сохранён ' + esc(when) + ')' : ''),
      'Restored the draft of <b>' + esc(info.name || '') + '</b>' + (when ? ' (saved ' + esc(when) + ')' : '')
    );
  }
  function showRestoreBar(info) {
    if (!restoreBar) return;
    restoreBarInfo = info || {};
    renderRestoreText();
    restoreBar.hidden = false;
  }
  let restoreOpenBusy = false;
  async function openOriginalFromRestore() {
    if (!page || isMd() || !frameDoc) { hideRestoreBar(); return; }
    if (restoreOpenBusy) return;
    restoreOpenBusy = true;
    hideRestoreBar();
    if (editingText) finishTextEdit(true);
    try {
      const r = await fetch('/__live/state-reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ page: page.id, clientId }) });
      const j = await r.json().catch(() => null);
      if (!j || !j.ok) { toast(L('Не удалось открыть оригинал', 'Could not open the original')); return; }
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; }
      savingNow = false; saveSeq++; lastPushedHtml = '';
      page.rev = Math.max(page.rev, j.rev || 0); lastRev = page.rev;
      page.saved = false;
      history = []; future = [];
      const sep = page.url.indexOf('?') >= 0 ? '&' : '?';
      frame.src = page.url + sep + 'rev=' + page.rev + '&from=reset';
      toast(L('Открыт оригинал с диска; копия черновика осталась в «Версиях файла»', 'Opened the original from disk; a draft copy remains in “File versions”'), 3400);
      syncTop(); updateConnStatus();
    } catch (e) { connected = false; updateConnStatus(); }
    finally { restoreOpenBusy = false; }
  }
  // Подписи версий, которые сервер пишет в versions/index.json, — переводим известные для англ. интерфейса
  const VERSION_LABELS_EN = {
    'Оригинал при открытии': 'Original on open',
    'Черновик перед открытием заново': 'Draft before reopening',
    'Черновик перед возвратом версии': 'Draft before restoring a version',
    'Оригинал перед сохранением': 'Original before saving',
    'Сохранено в оригинал': 'Saved to original',
    'Черновик (автосохранение)': 'Draft (autosave)',
    'Черновик перед сбросом': 'Draft before reset',
  };
  function versionLabel(lb) { const s = lb || L('Версия', 'Version'); return L(s, VERSION_LABELS_EN[s] || s); }
  let vState = { status: 'idle', items: [] };
  function renderVersions() {
    if (!vlist) return;
    if (vState.status === 'loading') { vlist.innerHTML = '<div class="vempty">' + L('Загрузка…', 'Loading…') + '</div>'; return; }
    if (vState.status === 'error') { vlist.innerHTML = '<div class="vempty">' + L('Не удалось загрузить версии', 'Could not load versions') + '</div>'; return; }
    const items = vState.items || [];
    if (!items.length) {
      vlist.innerHTML = '<div class="vempty">' + L('Версий пока нет. Они появятся при открытии файла, сохранении в оригинал и автосохранении черновика.', 'No versions yet. They will appear when a file is opened, saved to original, or a draft is autosaved.') + '</div>';
      return;
    }
    vlist.innerHTML = items.map((it) => {
      const lb = versionLabel(it.label);
      return '<div class="vitem">' +
        '<div class="vitem-meta"><div class="vitem-when">' + esc(fmtWhen(it.ts)) + '</div><div class="vitem-label" title="' + esc(lb) + '">' + esc(lb) + '</div></div>' +
        '<span class="vitem-size">' + esc(fmtSize(it.size)) + '</span>' +
        '<button type="button" class="tbtn" data-vrestore="' + esc(it.id) + '" title="' + L('Загрузить эту версию в черновик', 'Load this version into the draft') + '">' + L('Вернуть', 'Restore') + '</button>' +
      '</div>';
    }).join('');
  }
  let vSeq = 0;
  function closeVersions() {
    vSeq++;
    if (vmodal) vmodal.hidden = true;
  }
  async function openVersions() {
    if (!page || !vmodal) return;
    closeSaveMenu(); closeInfo();
    const seq = ++vSeq;
    vmodal.hidden = false;
    if (vmodalFile) vmodalFile.textContent = (page.name || '') + (page.path ? ' — ' + page.path : '');
    vState = { status: 'loading', items: [] };
    renderVersions();
    let r = null;
    try { r = await (await fetch('/__live/versions?path=' + encodeURIComponent(page.path || ''))).json(); } catch {}
    if (seq !== vSeq || vmodal.hidden) return;
    if (!r || !r.ok) { vState = { status: 'error', items: [] }; renderVersions(); return; }
    vState = { status: 'ok', items: Array.isArray(r.items) ? r.items : [] };
    renderVersions();
  }
  async function restoreVersion(id) {
    if (!page || !id) return;
    if (isMd() && mdDirty) {
      const ok = window.confirm(L('В редакторе есть несохранённые правки. Заменить их выбранной версией?', 'There are unsaved changes in the editor. Replace them with the selected version?'));
      if (!ok) return;
    }
    const btn = vlist ? vlist.querySelector('[data-vrestore="' + id + '"]') : null;
    if (btn) btn.disabled = true;
    let r = null;
    try {
      r = await (await fetch('/__live/version-restore', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ page: page.id, path: page.path, name: page.name, versionId: id, clientId }),
      })).json();
    } catch {}
    if (btn) btn.disabled = false;
    if (!r || !r.ok) { toast(L('Не удалось вернуть версию', 'Could not restore the version')); return; }
    const when = r.item && r.item.ts ? fmtWhen(r.item.ts) : '';
    closeVersions();
    if (r.kind === 'md') {
      if (typeof r.content === 'string') {
        mdSrc.value = r.content;
        mdSrc.dispatchEvent(new Event('input', { bubbles: true }));
      }
      toast(L('Версия' + (when ? ' от ' + when : '') + ' загружена в редактор — сохраните в оригинал, если нужно', 'Version' + (when ? ' from ' + when : '') + ' loaded into the editor — save to original if needed'), 3600);
      return;
    }
    if (editingText) finishTextEdit(true);
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; }
    savingNow = false; saveSeq++; lastPushedHtml = '';
    drag = null;
    hideRestoreBar();
    page.rev = Math.max(page.rev, r.rev || 0); lastRev = page.rev;
    page.saved = true;
    history = []; future = [];
    const sep = page.url.indexOf('?') >= 0 ? '&' : '?';
    frame.src = page.url + sep + 'rev=' + page.rev + '&from=version';
    toast(L('Версия' + (when ? ' от ' + when : '') + ' возвращена в черновик — оригинал изменится только по «В оригинал»', 'Version' + (when ? ' from ' + when : '') + ' restored into the draft — the original changes only via “To original”'), 4000);
    syncTop(); updateConnStatus();
  }
  // при закрытии вкладки не терять последнюю правку: если автосохранение ещё не успело уйти,
  // отправляем черновик принудительно через sendBeacon (обычный fetch при выгрузке страницы может быть отменён)
  function flushDraftOnClose() {
    if (!page || isMd() || !frameDoc || frameDoc !== boundDoc) return;
    if (!saveTimer && !savingNow && !editingText) return;
    // правка текста могла ещё не завершиться (blur не случился) — снимаем contenteditable и берём DOM как есть
    if (editingText) { try { editingText.el.removeAttribute('contenteditable'); } catch {} editingText = null; }
    let html = '';
    try { html = '<!doctype html>\n' + frameDoc.documentElement.outerHTML; } catch { return; }
    if (!html || html === lastPushedHtml) return;
    const payload = JSON.stringify({ page: page.id, path: page.path, name: page.name, html, clientId });
    try {
      const blob = new Blob([payload], { type: 'application/json' });
      if (navigator.sendBeacon && navigator.sendBeacon('/__live/state', blob)) return;
    } catch {}
    try {
      fetch('/__live/state', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, keepalive: true });
    } catch {}
  }
  window.addEventListener('pagehide', flushDraftOnClose);

  // другое окно (или агент) изменил страницу — перезагружаем iframe: сервер отдаст сохранённый HTML
  // kind: 'window' | 'file' (агент) | 'reset' (сброс всех правок) | 'commit' (сохранено в оригинал)
  function applyRemoteState(kind) {
    if (!page) return;
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; }
    savingNow = false; saveSeq++; lastPushedHtml = '';
    if (editingText) finishTextEdit(true);
    drag = null;
    const sep = page.url.indexOf('?') >= 0 ? '&' : '?';
    frame.src = page.url + sep + 'rev=' + page.rev + '&from=' + (kind === 'file' ? 'agent' : kind);
    if (kind === 'reset' || kind === 'commit') hideRestoreBar();
    if (kind === 'window') toast(L('Страница обновлена в другом окне', 'Page updated in another window'));
    else if (kind === 'reset') toast(L('Правки сброшены в другом окне', 'Edits reset in another window'));
    else if (kind === 'commit') toast(L('Правки сохранены в оригинал в другом окне', 'Edits saved to original in another window'));
    updateConnStatus();
  }
  function disconnectSSE() {
    if (es) { try { es.close(); } catch {} es = null; }
    connected = false;
  }
  function connectSSE() {
    disconnectSSE();
    if (!page) return;
    let ev;
    try { ev = new EventSource('/__live/events?page=' + encodeURIComponent(page.id) + '&path=' + encodeURIComponent(page.path) + '&name=' + encodeURIComponent(page.name)); } catch { return; }
    es = ev;
    ev.onopen = () => { if (es !== ev) return; connected = true; updateConnStatus(); };
    ev.onerror = () => { if (es !== ev) return; connected = false; updateConnStatus(); };
    ev.onmessage = (e) => {
      if (es !== ev) return;
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (!m || !m.type) return;
      if (m.type === 'hello') {
        connected = true; clientsCount = m.clients || 1;
        if (typeof m.rev === 'number') { page.rev = Math.max(page.rev, m.rev); lastRev = page.rev; }
        request = m.request || null;
        queue = Array.isArray(m.queue) ? m.queue : [];
        comments = Array.isArray(m.comments) ? m.comments : [];
        setPolishUI(); renderComments();
        if (mode === 'edit') updateBox();
        updateConnStatus();
      } else if (m.type === 'clients') {
        clientsCount = m.clients || 1; updateConnStatus();
      } else if (m.type === 'state') {
        if (m.by === clientId) { if (m.rev > page.rev) page.rev = m.rev; lastRev = Math.max(lastRev, m.rev); return; }
        if (m.rev <= lastRev) return;
        lastRev = m.rev; page.rev = m.rev;
        // сброс/сохранение в оригинал — черновика больше нет; правка из другого окна или от агента — черновик есть
        if (m.reset || m.committed) page.saved = false; else page.saved = true;
        applyRemoteState(m.by === 'file' ? 'file' : m.reset ? 'reset' : m.committed ? 'commit' : 'window');
      } else if (m.type === 'request') {
        onRequestMsg(m.request || null);
      } else if (m.type === 'queue') {
        queue = Array.isArray(m.queue) ? m.queue : [];
        renderComments();
      } else if (m.type === 'comments') {
        comments = Array.isArray(m.comments) ? m.comments : [];
        renderComments();
        if (mode === 'edit') updateBox();
      }
    };
  }
  function pendingRequest() { return !!(request && (request.status === 'new' || request.status === 'paused')); }
  function setPolishUI() {
    const mine = pendingRequest() && request.kind !== 'comments';
    if (btnPolish) {
      // пока агент выравнивает по запросу — крутится искорка (кнопка остаётся активной)
      btnPolish.classList.toggle('waiting', mine && request.status !== 'paused');
      btnPolish.title = (mine ? L('Агент выравнивает по запросу… Клик — выровнять сразу. ', 'The agent is aligning on request… Click to align right away. ') : '') +
        (AGENT_POLISH_STUB
          ? L('Автовыравнивание — выровнять сразу: выбранные элементы или всю страницу. Shift+клик — Автовыравнивание агентом (планируется в следующих релизах)', 'Auto-align — align right away: selected elements or the whole page. Shift+click — Agent auto-align (planned for future releases)')
          : L('Автовыравнивание — выровнять сразу: выбранные элементы или всю страницу. Shift+клик — попросить агента сделать красиво', 'Auto-align — align right away: selected elements or the whole page. Shift+click — ask the agent to polish it'));
    }
    renderComments();
  }
  function reqElapsedMs() {
    const t0 = Date.parse(String((request && request.createdAt) || ''));
    return isFinite(t0) ? Math.max(0, Date.now() - t0) : null;
  }
  function fmtElapsed(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
    const two = (v) => String(v).padStart(2, '0');
    return h ? h + ':' + two(m) + ':' + two(s) : m + ':' + two(s);
  }
  function updateReqTime() {
    const el = document.getElementById('reqTime');
    if (!el || !request || !pendingRequest()) { stopReqTimer(); return; }
    const ms = reqElapsedMs();
    if (ms != null) el.textContent = L('прошло ', 'elapsed ') + fmtElapsed(ms);
  }
  function stopReqTimer() {
    if (reqTimer) { clearInterval(reqTimer); reqTimer = null; }
  }
  function syncReqTimer() {
    if (!request || !pendingRequest() || !document.getElementById('reqTime')) { stopReqTimer(); return; }
    updateReqTime();
    if (!reqTimer) reqTimer = setInterval(updateReqTime, 1000);
  }
  function requestCardHtml() {
    if (!request || !pendingRequest()) return '';
    const paused = request.status === 'paused';
    const n = (request.comments || []).length;
    const title = request.kind === 'comments'
      ? (paused ? L('Пауза — агент ждёт продолжения', 'Paused — the agent is waiting to continue') : L('Агент получил замечания (' + n + ') и правит страницу…', 'The agent received the comments (' + n + ') and is editing the page…'))
      : (paused ? L('Пауза — агент ждёт продолжения', 'Paused — the agent is waiting to continue') : L('Агент выравнивает по запросу…', 'The agent is aligning on request…'));
    const ms = reqElapsedMs();
    return '<div class="reqcard' + (paused ? ' paused' : '') + '">' +
      '<div class="reqcard-t">' + esc(title) + '</div>' +
      (ms != null ? '<div class="reqcard-time" id="reqTime" title="' + L('С момента отправки запроса агенту', 'Since the request was sent to the agent') + '">' + L('прошло ', 'elapsed ') + fmtElapsed(ms) + '</div>' : '') +
      '<div class="reqcard-b">' +
      '<button type="button" class="reqbtn" data-reqact="' + (paused ? 'resume' : 'pause') + '">' + (paused ? L('Продолжить', 'Resume') : L('Пауза', 'Pause')) + '</button>' +
      '<button type="button" class="reqbtn stop" data-reqact="cancel">' + L('Остановить', 'Stop') + '</button>' +
      '</div></div>';
  }
  function queueCardsHtml() {
    if (!page) return '';
    const mine = queue.filter((q) => q && q.page === page.id);
    if (!mine.length) return '';
    return mine.map((q) => {
      const n = q.comments || 0;
      const title = q.kind === 'comments'
        ? L('В очереди: замечания (' + n + ')', 'Queued: comments (' + n + ')')
        : L('В очереди: запрос агенту', 'Queued: agent request');
      return '<div class="reqcard queued"><div class="reqcard-t">' + esc(title) + '</div>' +
        (q.text ? '<div class="reqcard-q" title="' + esc(q.text) + '">' + esc(q.text) + '</div>' : '') + '</div>';
    }).join('');
  }
  async function requestAction(action) {
    if (!page || !request) return;
    try {
      const r = await fetch('/__live/request-action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ page: page.id, action }) });
      const j = await r.json();
      if (j && j.ok && j.request) {
        request = j.request;
        setPolishUI();
        if (action === 'pause') toast(L('Пауза — агент ждёт продолжения', 'Paused — the agent is waiting to continue'));
        else if (action === 'resume') toast(L('Агент продолжает работу', 'The agent continues working'));
        else if (action === 'cancel') toast(L('Запрос агенту остановлен', 'Agent request stopped'));
      } else toast(L('Не удалось изменить запрос', 'Could not change the request'));
    } catch (e) { connected = false; updateConnStatus(); }
  }
  // Заглушка: выравнивание Основным Агентом харнесса отложено до следующих релизов
  // (подключение агента и отдельной модели — отдельная настройка в будущем).
  const AGENT_POLISH_STUB = true;
  // Shift+клик по ✨: запрос агенту «сделать красиво». Пока он в работе, страницу
  // менять нельзя: первая же правка пользователя отменяет запрос (сервер не примет устаревшую правку).
  async function requestPolish() {
    if (AGENT_POLISH_STUB) { toast(L('Автовыравнивание агентом планируется в следующих релизах', 'Agent auto-align is planned for future releases'), 3600); return; }
    if (!page || !frameDoc) return;
    if (pendingRequest()) { toast(request.kind === 'comments' ? L('Агент уже работает над замечаниями — жди или останови запрос', 'The agent is already working on comments — wait or stop the request') : L('Агент уже выравнивает — жди или останови запрос', 'The agent is already aligning — wait or stop the request')); return; }
    if (editingText) finishTextEdit(false);
    const sel = selRoots().map(cssPath).filter(Boolean);
    const text = sel.length ? L('Сделать красиво (агент): выбранные элементы (' + sel.length + '): ', 'Polish (agent): selected elements (' + sel.length + '): ') + sel.join(', ') : L('Сделать красиво (агент): вся страница', 'Polish (agent): whole page');
    try {
      const r = await fetch('/__live/agent-request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ page: page.id, text, selection: sel, device }) });
      const j = await r.json();
      if (j && j.ok && j.request) { request = j.request; setPolishUI(); toast(L('Запрос агенту отправлен ✨ Можно поставить на паузу или остановить справа', 'Request sent to the agent ✨ You can pause or stop it on the right')); }
      else if (j && j.error === 'busy') { if (j.request && j.request.page === page.id) request = j.request; setPolishUI(); toast(L('Агент уже работает над запросом — чуть позже', 'The agent is already working on a request — try again later')); }
      else toast(L('Не удалось отправить запрос', 'Could not send the request'));
    } catch (e) { connected = false; updateConnStatus(); }
  }
  function onRequestMsg(r) {
    const prev = request;
    request = r || null;
    setPolishUI();
    if (r && prev && prev.id === r.id) {
      if (r.status === 'done' && prev.status === 'new') toast(L('Агент обновил страницу ✓', 'The agent updated the page ✓'));
      else if (r.status === 'cancelled' && prev.status !== 'cancelled' && r.cancelReason === 'user-edit') toast(L('Запрос агенту отменён: страница изменилась', 'Agent request cancelled: the page has changed'));
    }
  }
  // селектор элемента в документе страницы — им помечаются замечания и запросы к агенту
  function cssEsc(s) { try { return CSS.escape(s); } catch { return String(s).replace(/[^a-zA-Z0-9_-]/g, '\\$&'); } }
  function cssPath(el) {
    const doc = frameDoc; if (!doc || !el || !el.isConnected) return '';
    const parts = [];
    let a = el;
    for (let n = 0; a && a.nodeType === 1 && a !== doc.documentElement && n < 60; n++) {
      if (a === doc.body) { parts.unshift('body'); break; }
      let seg = a.tagName.toLowerCase();
      if (a.id) {
        let uniq = false;
        try { uniq = doc.querySelectorAll('#' + cssEsc(a.id)).length === 1; } catch {}
        if (uniq) { parts.unshift('#' + cssEsc(a.id)); break; }
        seg += '#' + cssEsc(a.id);
      }
      const p = a.parentElement;
      if (p) {
        const sibs = [...p.children].filter((c) => c.tagName === a.tagName);
        if (sibs.length > 1) seg += ':nth-of-type(' + (sibs.indexOf(a) + 1) + ')';
      }
      parts.unshift(seg);
      a = a.parentElement;
    }
    return parts.join(' > ');
  }
  function commentTargetLabel() {
    const els = selEls();
    if (!els.length) return '';
    const names = els.map((e) => {
      const t = String(e.textContent || '').replace(/\s+/g, ' ').trim();
      return elLabel(e) + (t ? L(' «', ' “') + (t.length > 22 ? t.slice(0, 22) + '…' : t) + L('»', '”') : '');
    });
    return names.length <= 3 ? names.join(', ') : names.slice(0, 3).join(', ') + L(' и ещё ', ' and ') + (names.length - 3) + L('', ' more');
  }
  function renderCommentTarget() {
    if (cmodalTarget) cmodalTarget.innerHTML = '<b>' + L('К чему:', 'Target:') + '</b> ' + esc(commentTargetLabel());
  }
  const SNOW_FLAKES_HTML = '<span class="sflake" aria-hidden="true"><svg viewBox="0 0 16 16" aria-hidden="true"><use href="#uiSnowflake"/></svg></span>' +
    '<span class="sflake sm" style="animation-delay:-2.4s, -2.4s" aria-hidden="true"><svg viewBox="0 0 16 16" aria-hidden="true"><use href="#uiSnowflake"/></svg></span>' +
    '<span class="sflake sm" style="animation-delay:-4.8s, -4.8s" aria-hidden="true"><svg viewBox="0 0 16 16" aria-hidden="true"><use href="#uiSnowflake"/></svg></span>';
  function snowPath(w, h) {
    const r = Math.min(8, w / 2, h / 2);
    return 'path("M ' + r + ' 0 H ' + (w - r) + ' A ' + r + ' ' + r + ' 0 0 1 ' + w + ' ' + r + ' V ' + (h - r) + ' A ' + r + ' ' + r + ' 0 0 1 ' + (w - r) + ' ' + h + ' H ' + r + ' A ' + r + ' ' + r + ' 0 0 1 0 ' + (h - r) + ' V ' + r + ' A ' + r + ' ' + r + ' 0 0 1 ' + r + ' 0 Z")';
  }
  // Снежинки (3 шт.) бегут по контуру кнопки; путь строится по её фактическому размеру.
  function syncSnowPaths() {
    const btns = document.querySelectorAll('.cmts-send, .cmts-copy, #modeSeg button[data-mode="edit"]');
    for (const b of btns) {
      const w = b.offsetWidth, h = b.offsetHeight;
      if (!w || !h) continue;
      const p = snowPath(w, h);
      for (const f of b.querySelectorAll('.sflake')) f.style.setProperty('offset-path', p);
    }
  }
  function renderComments() {
    if (!cmtsEl) { stopReqTimer(); return; }
    if (!page) { cmtsEl.innerHTML = ''; stopReqTimer(); return; }
    const pending = pendingRequest();
    const card = requestCardHtml() + queueCardsHtml();
    if (!comments.length) {
      cmtsEl.innerHTML = '<div class="cmts-head"><span class="cmts-title">' + L('Замечания ', 'Comments ') + info('comments') + '</span></div>' + card +
        '<div class="cmts-empty">' + L('Выдели элемент(ы), жми <b>«Комментарий»</b> вверху и напиши, что поправить. Замечания копятся здесь и уходят агенту одной кнопкой.', 'Select element(s), click <b>“Comment”</b> at the top, and write what to fix. Comments are collected here and sent to the agent with one button.') + '</div>';
      syncReqTimer();
      return;
    }
    const sendLabel = L('Отправить агенту (', 'Send to agent (') + comments.length + ')';
    const sendTitle = pending ? L('Добавить замечания в очередь агенту', 'Add comments to the agent queue') : L('Отправить все замечания агенту на доработку', 'Send all comments to the agent for revision');
    const copyLabel = L('Скопировать в чат для Агента (', 'Copy to chat for the agent (') + comments.length + ')';
    const copyTitle = L('Скопировать замечания в буфер обмена — вставь в поле ввода чата и отправь вручную', 'Copy the comments to the clipboard — paste into the chat input and send them yourself');
    cmtsEl.innerHTML = '<div class="cmts-head"><span class="cmts-title">' + L('Замечания ', 'Comments ') + '<i>(' + comments.length + ')</i> ' + info('comments') + '</span><button type="button" class="cmts-send" id="cmtsSend" title="' + sendTitle + '">' + esc(sendLabel) + SNOW_FLAKES_HTML + '</button></div>' + card +
      '<div class="cmts-list">' + comments.map((c, i) => { const tgt = c.targetLabel || L('вся страница', 'whole page'); return '<div class="cmt" data-cid="' + esc(c.id) + '">' +
        '<button type="button" class="cmt-del" data-cdel="' + esc(c.id) + '" title="' + L('Удалить замечание', 'Delete comment') + '">✕</button>' +
        '<div class="cmt-target" title="' + esc(tgt) + '">' + (i + 1) + '. ' + esc(tgt) + '</div>' +
        '<div class="cmt-text">' + esc(c.text) + '</div>' +
      '</div>'; }).join('') + '</div>' +
      '<button type="button" class="cmts-copy" id="cmtsCopy" title="' + copyTitle + '">' + esc(copyLabel) + SNOW_FLAKES_HTML + '</button>';
    syncSnowPaths();
    syncReqTimer();
  }
  function openCommentModal() {
    if (!page || !frameDoc) return;
    if (!selection.size) { toast(L('Сначала выбери элемент или несколько', 'First select one or more elements')); return; }
    if (editingText) finishTextEdit(true);
    if (!cmodal) return;
    cmodalOpen = true;
    renderCommentTarget();
    if (cmodalText) cmodalText.value = '';
    cmodal.hidden = false;
    renderSelbar();
    setTimeout(() => { try { if (cmodalText) cmodalText.focus(); } catch {} }, 30);
  }
  function closeCommentModal() {
    if (!cmodalOpen) return;
    cmodalOpen = false;
    if (cmodal) cmodal.hidden = true;
    renderSelbar();
  }
  async function saveComment() {
    if (!cmodalOpen || !page) return;
    const text = String(cmodalText ? cmodalText.value : '').trim();
    if (!text) { toast(L('Напиши, что поправить', 'Write what to fix')); try { cmodalText.focus(); } catch {} return; }
    const els = selEls();
    if (!els.length) { toast(L('Сначала выбери элемент или несколько', 'First select one or more elements')); closeCommentModal(); return; }
    const target = els.map(cssPath).filter(Boolean);
    const targetLabel = commentTargetLabel();
    try {
      const r = await fetch('/__live/comment', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'add', page: page.id, target, targetLabel, text }) });
      const j = await r.json();
      if (j && j.ok) {
        comments = j.comments || comments;
        closeCommentModal();
        renderComments();
        if (mode === 'edit') updateBox();
        toast(L('Замечание добавлено (всего ' + comments.length + ') — отправить агенту можно справа', 'Comment added (total ' + comments.length + ') — you can send it to the agent on the right'));
      } else toast(L('Не удалось сохранить замечание', 'Could not save the comment'));
    } catch (e) { connected = false; updateConnStatus(); }
  }
  async function deleteComment(id) {
    if (!page) return;
    try {
      const r = await fetch('/__live/comment', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'delete', page: page.id, id }) });
      const j = await r.json();
      if (j && j.ok) { comments = j.comments || []; renderComments(); if (mode === 'edit') updateBox(); }
    } catch (e) { connected = false; updateConnStatus(); }
  }
  async function sendComments() {
    if (!page || !comments.length) return;
    try {
      const r = await fetch('/__live/comment', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'send', page: page.id, device }) });
      const j = await r.json();
      if (j && j.ok) {
        const n = ((j.request && j.request.comments) || []).length;
        const wasQueued = !!(j.queued || (j.request && j.request.status === 'queued'));
        comments = j.comments || [];
        if (Array.isArray(j.queue)) queue = j.queue;
        if (!wasQueued && j.request) request = j.request;
        setPolishUI();
        if (mode === 'edit') updateBox();
        toast(wasQueued
          ? L('Замечания в очереди у агента (' + n + ')', 'Comments queued for the agent (' + n + ')')
          : L('Замечания отправлены агенту (' + n + ') ✨', 'Comments sent to the agent (' + n + ') ✨'));
      } else if (j && j.error === 'busy') {
        if (j.request && j.request.page === page.id) request = j.request;
        if (Array.isArray(j.comments)) comments = j.comments;
        setPolishUI();
        if (mode === 'edit') updateBox();
        toast(L('Агент ещё работает над прошлым запросом — чуть позже', 'The agent is still working on the previous request — try again later'));
      } else if (j && j.error === 'no-comments') {
        comments = j.comments || []; renderComments(); if (mode === 'edit') updateBox();
      } else toast(L('Не удалось отправить замечания', 'Could not send the comments'));
    } catch (e) { connected = false; updateConnStatus(); }
  }
  async function copyToClipboard(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
    } catch {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.top = '0';
      document.body.appendChild(ta); ta.focus(); ta.select();
      const ok = document.execCommand('copy'); ta.remove(); return ok;
    } catch { return false; }
  }
  let copyingComments = false;
  async function copyComments() {
    if (!page || !comments.length || copyingComments) return;
    copyingComments = true;
    try {
      const r = await fetch('/__live/comment', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'copy', page: page.id, device }) });
      const j = await r.json();
      if (j && j.ok) {
        const wasQueued = !!(j.queued || (j.request && j.request.status === 'queued'));
        const n = ((j.request && j.request.comments) || []).length || comments.length;
        const text = j.copyText || '';
        comments = j.comments || [];
        if (Array.isArray(j.queue)) queue = j.queue;
        if (!wasQueued && j.request) request = j.request;
        setPolishUI();
        if (mode === 'edit') updateBox();
        const copied = text ? await copyToClipboard(text) : false;
        toast(copied
          ? L('Скопировано (' + n + '). Вставь в поле ввода чата (Ctrl+V) и отправь вручную', 'Copied (' + n + '). Paste into the chat input (Ctrl+V) and send it yourself')
          : L('Замечания готовы, но скопировать в буфер не удалось', 'Comments are ready, but copying to the clipboard failed'));
      } else if (j && j.error === 'no-comments') {
        comments = j.comments || []; renderComments(); if (mode === 'edit') updateBox();
      } else toast(L('Не удалось подготовить замечания', 'Could not prepare the comments'));
    } catch (e) { connected = false; updateConnStatus(); }
    finally { copyingComments = false; }
  }

  // ======================= узкие окна: панели-шторки =======================
  const isNarrow = () => narrowMQ.matches;
  function setDrawer(side, open) {
    if (side === 'left') drawer.left = !!open; else drawer.right = !!open;
    if (leftPanel) leftPanel.classList.toggle('open', !!drawer.left && isNarrow());
    if (rightPanel) rightPanel.classList.toggle('open', !!drawer.right && isNarrow());
    renderSelbar();
  }
  function renderSelbar() {
    if (!selbar) return;
    const show = isNarrow() && mode === 'edit' && !!frameDoc && selEls().length > 0 && !editingText && !drawer.right && !cmodalOpen && fmodal.hidden;
    selbar.classList.toggle('narrow-show', show);
    const html = show ? '<button type="button" class="primary" data-sb="props">' + L('Свойства', 'Properties') + '</button><button type="button" data-sb="dup">' + L('Дублировать', 'Duplicate') + '</button><button type="button" class="danger" data-sb="del">' + L('Удалить', 'Delete') + '</button>' : '';
    if (html !== selbarHtml) { selbarHtml = html; selbar.innerHTML = html; }
  }
  function onNarrowChange() {
    if (!isNarrow()) { drawer.left = false; drawer.right = false; }
    setDrawer('left', drawer.left);
    setDrawer('right', drawer.right);
    layoutFrame();
    if (mode === 'edit') updateBox();
  }

  // ======================= загрузка страницы в iframe =======================
  function resetTracking() {
    if (editingText) { try { editingText.el.removeAttribute('contenteditable'); } catch {} editingText = null; }
    drag = null; selection = new Set();
    hoverBox.hidden = true; selBox.hidden = true; multiBox.hidden = true;
    extraSig = ''; ovExtra.innerHTML = '';
    history = []; future = [];
    geom = new WeakMap(); orig = new WeakMap(); hiddenPrev = new WeakMap();
    expanded = new Set();
    zoomMode = 'fit'; zoomValue = 1;
    if (stageScroll) { stageScroll.scrollLeft = 0; stageScroll.scrollTop = 0; }
  }
  function loadPage(info) {
    if (info && info.kind === 'md') return loadMdPage(info);
    exitMdMode();
    resetTracking();
    hideRestoreBar();
    closeVersions();
    closeCommentModal();
    pageInfo = info;
    page = { id: info.page, path: info.path, name: info.name, url: info.url, rev: info.rev || 0, saved: !!info.saved, stateFile: info.stateFile || '' };
    lastRev = page.rev;
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; }
    savingNow = false; saveSeq++; lastPushedHtml = '';
    comments = []; request = null; clientsCount = 1; connected = false;
    setPolishUI();
    setStatus(L('Загрузка…', 'Loading…'));
    frameDoc = null; frameWin = null; boundDoc = null;
    overlay.hidden = true; overlay.classList.remove('text-editing', 'panning');
    frameWrap.classList.remove('editing');
    stopTick();
    frameWrap.hidden = false; emptyEl.hidden = true;
    fnameEl.textContent = info.name || ''; fnameEl.title = info.path || '';
    frame.src = info.url;
    mode = 'view';
    document.querySelectorAll('#modeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.mode === 'view'));
    layoutFrame();
    syncTop(); renderProps(); renderLayers();
    connectSSE();
  }
  function onFrameLoad() {
    if (!pageInfo) return;
    let d = null, w = null;
    try { d = frame.contentDocument; w = frame.contentWindow; } catch {}
    if (!d || !w) return;
    if (d === boundDoc) return;
    if (!d.body || (d.location && d.location.href === 'about:blank')) return;
    // новая страница (в т.ч. если в просмотре перешли по ссылке) — прежние правки и история относятся к старому DOM
    resetTracking();
    boundDoc = d; frameDoc = d; frameWin = w;
    try { w.addEventListener('resize', () => { if (mode === 'edit') updateBox(); }); } catch {}
    try { w.addEventListener('scroll', () => { if (mode === 'edit') updateBox(); }, true); } catch {}
    try { d.addEventListener('keydown', onKey, true); } catch {}
    layoutFrame();
    if (mode === 'edit') { overlay.hidden = false; startTick(); }
    syncTop(); renderProps(); renderLayers(); updateActbar();
  }

  // ======================= диалог «Открыть» =======================
  let fsSel = null, fmBusy = false, fmInfo = null, fsBusyHint = '';
  let fpvUrl = '', fpvSeq = 0, fpvShot = '', fpvShotUrl = '';
  let fmPreviewOn = false;   // миниатюра в диалоге «Открыть»: по умолчанию выключена
  try { fmPreviewOn = localStorage.getItem('live_fm_preview') === '1'; } catch {}
  // панель «Последние» слева в диалоге «Открыть»: по умолчанию развёрнута, состояние запоминается
  let fmRecentOpen = true;
  try { fmRecentOpen = localStorage.getItem('live_fm_recent') !== '0'; } catch {}
  function applyFmRecentState() {
    if (!fmRecent) return;
    fmRecent.classList.toggle('collapsed', !fmRecentOpen);
    if (fmRecentToggle) {
      fmRecentToggle.classList.toggle('right', !fmRecentOpen);
      const tip = fmRecentOpen ? L('Свернуть последние файлы', 'Collapse recent files') : L('Показать последние файлы', 'Show recent files');
      fmRecentToggle.title = tip;
      fmRecentToggle.setAttribute('aria-label', tip);
      fmRecentToggle.setAttribute('aria-expanded', fmRecentOpen ? 'true' : 'false');
    }
  }
  function renderFmRecent(items) {
    if (!fmRecentList) return;
    if (!items || !items.length) {
      fmRecentList.innerHTML = '<div class="fm-recent-empty">' + L('Пока пусто. Открой файл — он появится здесь.', 'Empty so far. Open a file — it will appear here.') + '</div>';
      return;
    }
    fmRecentList.innerHTML = items.map((it) => {
      const dir = String(it.path || '').replace(/[\\/][^\\/]*$/, '');
      return '<button type="button" class="fm-recent-item" data-path="' + esc(it.path) + '" title="' + esc(it.path) + '">' +
        '<span class="fr-ico">' + (it.kind === 'md' ? '<span class="md-ico">MD</span>' : '📄') + '</span>' +
        '<span class="fr-t"><span class="fr-name">' + esc(it.name || '') + '</span><span class="fr-dir">' + esc(dir) + '</span></span></button>';
    }).join('');
  }
  let fmRecentSeq = 0;
  let fmRecentItems = null;   // null — загружается; 'error' — ошибка; иначе массив последних файлов
  function renderFmRecentView() {
    if (!fmRecentList) return;
    if (fmRecentItems === null) { fmRecentList.innerHTML = '<div class="fm-recent-empty">' + L('Загрузка…', 'Loading…') + '</div>'; return; }
    if (fmRecentItems === 'error') { fmRecentList.innerHTML = '<div class="fm-recent-empty">' + L('Не удалось загрузить список', 'Could not load the list') + '</div>'; return; }
    renderFmRecent(fmRecentItems);
  }
  async function loadRecent() {
    if (!fmRecentList) return;
    const seq = ++fmRecentSeq;
    fmRecentItems = null;
    renderFmRecentView();
    let r = null;
    try { r = await (await fetch('/__live/recent')).json(); } catch {}
    if (seq !== fmRecentSeq || fmodal.hidden) return;
    if (!r || !r.ok) { fmRecentItems = 'error'; renderFmRecentView(); return; }
    fmRecentItems = r.items || [];
    renderFmRecentView();
  }
  function fpvHintText() { return L('Выбери HTML- или MD-файл слева — здесь появится его миниатюра.', 'Select an HTML or MD file on the left — its thumbnail will appear here.'); }
  // кнопка-стрелка в шапке предпросмотра: панель развёрнута — предпросмотр включён, свёрнута — выключен
  function applyFmPreviewState() {
    if (!fmPrevToggle) return;
    fmPrevToggle.classList.toggle('right', fmPreviewOn);
    fmPrevToggle.title = fmPreviewOn
      ? L('Свернуть предпросмотр (выключить; файл будет открываться сразу по клику)', 'Collapse preview (turn off; files will open immediately on click)')
      : L('Развернуть предпросмотр (миниатюра выбранного файла)', 'Expand preview (thumbnail of the selected file)');
    fmPrevToggle.setAttribute('aria-label', fmPreviewOn ? L('Свернуть предпросмотр', 'Collapse preview') : L('Показать предпросмотр', 'Show preview'));
    fmPrevToggle.setAttribute('aria-expanded', fmPreviewOn ? 'true' : 'false');
  }
  function setFmPreview(on, save) {
    fmPreviewOn = !!on;
    if (fmBody) fmBody.classList.toggle('no-prev', !fmPreviewOn);
    applyFmPreviewState();
    if (save) { try { localStorage.setItem('live_fm_preview', fmPreviewOn ? '1' : '0'); } catch {} }
    if (!fmPreviewOn) resetPreview('');
    else if (!fmodal.hidden) updatePreview();
  }
  function fmtSize(n) {
    if (!(n > 0)) return '';
    if (n < 1024) return n + L(' Б', ' B');
    if (n < 1024 * 1024) return Math.round(n / 1024) + L(' КБ', ' KB');
    return (Math.round(n / 1024 / 1024 * 10) / 10) + L(' МБ', ' MB');
  }
  let fmErrText = '';
  function updateFmButtons() {
    fmOpen.disabled = !fsSel || fmBusy;
    fmOpen.textContent = fmBusy ? L('Открываю…', 'Opening…') : L('Открыть', 'Open');
    fmHint.textContent = fsBusyHint || fmErrText || (fsSel ? fsSel.split(/[\\/]/).pop() : L('Выбери файл в списке', 'Select a file from the list'));
    fmHint.title = fsSel || '';
  }
  function resetPreview(hintHtml) {
    fpvSeq++; fpvUrl = ''; fpvShot = '';
    if (fpvShotUrl) { try { URL.revokeObjectURL(fpvShotUrl); } catch {} fpvShotUrl = ''; }
    if (fpvInfo) fpvInfo.innerHTML = '';
    fpvStage.innerHTML = '<div class="fpv-empty">' + (hintHtml || fpvHintText()) + '</div>';
  }
  function layoutPreview() {
    const fr = $('#fpvFrame'); if (!fr) return;
    const sw = fpvStage.clientWidth, sh = fpvStage.clientHeight;
    if (!sw || !sh) return;
    const s = sw / 1280;
    fr.style.width = '1280px';
    fr.style.height = Math.max(sh, Math.round(sh / s)) + 'px';
    fr.style.transform = 'scale(' + s + ')';
  }
  // есть ли на странице исполняемые скрипты (обычные или module), а не только JSON-данные
  function docUsesScripts(doc) {
    try {
      return Array.from(doc.querySelectorAll('script')).some((s) => {
        const t = String(s.getAttribute('type') || '').trim().toLowerCase();
        return !t || t === 'module' || t.indexOf('javascript') >= 0 || t.indexOf('ecmascript') >= 0;
      });
    } catch { return false; }
  }
  // страница, нарисованная скриптами (React/Vite и т.п.): в статичном DOM почти нет содержимого
  function docLooksEmpty(doc) {
    try {
      if (!doc || !doc.body) return true;
      const txt = String(doc.body.innerText || doc.body.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt.length >= 12) return false;
      const media = doc.body.querySelectorAll('img, svg, canvas, video, iframe, input, select, textarea, button');
      if (media.length >= 2) return false;
      let big = 0;
      for (const n of doc.body.querySelectorAll('*')) {
        const r = n.getBoundingClientRect();
        if (r.width >= 60 && r.height >= 24) { big++; if (big >= 3) return false; }
      }
      return true;
    } catch { return true; }
  }
  // снимок JS-страницы: сервер открывает её в headless Chrome/Edge и присылает PNG
  async function loadFsShot(file, shotKey, seq) {
    if (!fpvStage) return;
    const sw = fpvStage.clientWidth || 200, sh = fpvStage.clientHeight || 200;
    const hpx = Math.max(400, Math.min(2400, Math.round(1280 * sh / sw)));
    fpvUrl = ''; fpvShot = shotKey;
    fpvStage.innerHTML = '<div class="fpv-empty">' + L('Страница рисуется скриптами — делаю снимок в браузере…', 'The page is rendered by scripts — taking a screenshot in the browser…') + '</div>';
    try {
      const res = await fetch('/__live/thumb?path=' + encodeURIComponent(file.path) + '&h=' + hpx);
      if (seq !== fpvSeq || fmodal.hidden) return;
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.indexOf('image/') === 0) {
        const blob = await res.blob();
        if (seq !== fpvSeq || fmodal.hidden) return;
        if (fpvShotUrl) { try { URL.revokeObjectURL(fpvShotUrl); } catch {} }
        fpvShotUrl = URL.createObjectURL(blob);
        fpvStage.innerHTML = '<img class="fpv-shot" alt="" src="' + fpvShotUrl + '">';
      } else {
        if (seq === fpvSeq) fpvShot = '';
        fpvStage.innerHTML = '<div class="fpv-empty">' + L('Не удалось сделать миниатюру: страница рисуется скриптами, а Chrome/Edge не найден или не смог её открыть.', 'Could not make a thumbnail: the page is rendered by scripts, and Chrome/Edge was not found or could not open it.') + '</div>';
      }
    } catch (e) {
      if (seq !== fpvSeq) return;
      fpvShot = '';
      fpvStage.innerHTML = '<div class="fpv-empty">' + L('Не удалось сделать миниатюру (нет связи с сервером).', 'Could not make a thumbnail (no connection to the server).') + '</div>';
    }
  }
  // миниатюра выбранного файла: обычная страница — в маленьком iframe (sandbox без скриптов),
  // сжатая transform: scale(); страница со скриптами — снимок из headless-браузера
  function updatePreview() {
    if (!fmPreviewOn) { resetPreview(''); return; }
    const j = fmInfo;
    const file = (fsSel && j && j.ok) ? (j.files || []).find((f) => f.path === fsSel) : null;
    if (!file || !j.token) { if (fpvUrl || fpvShot) resetPreview(); return; }
    const url = '/local-res/' + j.token + '/' + encodeURIComponent(file.name);
    const shotKey = file.path + '|' + (file.mtime || 0);
    if (fpvUrl === url) { layoutPreview(); return; }
    if (fpvShot === shotKey) return;
    resetPreview();
    fpvUrl = url;
    const seq = fpvSeq;
    if (fpvInfo) fpvInfo.innerHTML = '<span class="fpv-name">' + esc(file.name) + '</span><span class="fpv-size">' + esc(fmtSize(file.size)) + '</span>';
    if (file.kind === 'md' || /\.(md|markdown)$/i.test(file.name)) {
      // Markdown: показываем отрисованный текст (тем же способом, что и в редакторе)
      fpvStage.innerHTML = '<div class="fpv-empty">' + L('Читаю файл…', 'Reading the file…') + '</div>';
      fetch(url).then((r) => (r.ok ? r.text() : Promise.reject(new Error('http')))).then((txt) => {
        if (seq !== fpvSeq || fmodal.hidden) return;
        fpvStage.innerHTML = '<div class="fpv-md"><div class="mdout">' + mdToHtml(txt) + '</div></div>';
      }).catch(() => {
        if (seq !== fpvSeq) return;
        fpvStage.innerHTML = '<div class="fpv-empty">' + L('Не удалось прочитать файл.', 'Could not read the file.') + '</div>';
      });
      return;
    }
    fpvStage.innerHTML = '<iframe id="fpvFrame" sandbox="allow-same-origin" tabindex="-1" aria-hidden="true" title="' + L('Миниатюра страницы', 'Page thumbnail') + '"></iframe>';
    layoutPreview();
    const fr = $('#fpvFrame');
    fr.addEventListener('load', () => {
      if (seq !== fpvSeq) return;
      let doc = null; try { doc = fr.contentDocument; } catch {}
      if (doc && doc.body && (docLooksEmpty(doc) || docUsesScripts(doc))) loadFsShot(file, shotKey, seq);
    });
    fr.src = url;
  }
  function openModal() {
    fmodal.hidden = false;
    fsSel = null; fsBusyHint = ''; fmInfo = null; fmErrText = ''; fmFsCode = ''; fmRecentItems = null;
    if (fmBody) fmBody.classList.toggle('no-prev', !fmPreviewOn);
    applyFmPreviewState();
    renderFmRecentView();
    updateFmButtons();
    fmList.innerHTML = '<div class="fm-empty">' + L('Загрузка…', 'Loading…') + '</div>';
    fmPlaces.innerHTML = '';
    setFmFolderLabel('');
    resetPreview();
    applyFmRecentState();
    loadRecent();
    loadFs('');
    setTimeout(() => { try { fmPath.focus(); fmPath.select(); } catch {} }, 30);
  }
  function closeModal() { if (umodalPending) closeUnsavedDialog(); fmodal.hidden = true; fsSel = null; fmInfo = null; resetPreview(''); }
  function setFmFolderLabel(dir) {
    if (!fmFilesPath) return;
    const s = String(dir || '').trim().replace(/[\\/]+$/, '');
    const label = s ? (s.split(/[\\/]/).pop() || s) : '';
    if (fmFilesPathText) fmFilesPathText.textContent = label;
    fmFilesPath.title = dir || '';
    fmFilesPath.hidden = !label;
  }
  let fmFsCode = '';   // код ошибки последней загрузки папки ('' — успешно)
  const PLACE_EN = { home: 'Home', desktop: 'Desktop', documents: 'Documents', downloads: 'Downloads', drive: 'Drive C:', root: '/' };
  const PLACE_EN_BY_RU = { 'Домашняя': 'Home', 'Рабочий стол': 'Desktop', 'Документы': 'Documents', 'Загрузки': 'Downloads', 'Диск C:': 'Drive C:', '/': '/' };
  function placeLabel(pl) {
    if (!pl) return '';
    if (lang !== 'en') return pl.name || '';
    return PLACE_EN[pl.key] || PLACE_EN_BY_RU[pl.name] || pl.name || '';
  }
  function fmFsErrorText(code) {
    if (code === 'denied') return L('Нет доступа к папке', 'No access to the folder');
    if (code === 'not-found') return L('Папка не найдена', 'Folder not found');
    if (code === 'not-html') return L('Это не HTML- и не MD-файл', 'This is not an HTML or MD file');
    return L('Не удалось открыть папку', 'Could not open the folder');
  }
  function renderFmPlaces(places) {
    const list = places || [];
    fmPlaces._places = list;
    fmPlaces.innerHTML = list.map((pl, i) => '<button type="button" class="fplace" data-place="' + i + '">' + esc(placeLabel(pl)) + '</button>').join('');
  }
  function renderFsList(r) {
    let html = '';
    if (r.parent) html += '<div class="fm-item fm-up" data-kind="dir" data-path="' + esc(r.parent) + '" title="' + L('Перейти на уровень вверх (родительская папка)', 'Go one level up (parent folder)') + '"><span class="ico"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 13V3.6M3.9 7.5 8 3.4l4.1 4.1" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg></span><span class="nm fm-up-dots">…</span><span class="fm-up-hint">' + L('на уровень вверх', 'one level up') + '</span></div>';
    for (const d of r.dirs || []) html += '<div class="fm-item" data-kind="dir" data-path="' + esc(d.path) + '"><span class="ico">📁</span><span class="nm">' + esc(d.name) + '</span></div>';
    for (const f of r.files || []) html += '<div class="fm-item' + (r.select && r.select === f.path ? ' sel' : '') + '" data-kind="file" data-path="' + esc(f.path) + '"><span class="ico">' + (f.kind === 'md' ? '<span class="md-ico">MD</span>' : '📄') + '</span><span class="nm">' + esc(f.name) + '</span><span class="sz">' + esc(fmtSize(f.size)) + '</span></div>';
    fmList.innerHTML = html || '<div class="fm-empty">' + L('В этой папке нет HTML/MD-файлов и подпапок', 'No HTML/MD files or subfolders in this folder') + '</div>';
  }
  async function loadFs(dir) {
    fsBusyHint = L('Загрузка…', 'Loading…'); updateFmButtons();
    let r = null;
    try { r = await (await fetch('/__live/fs' + (dir ? '?dir=' + encodeURIComponent(dir) : ''))).json(); } catch {}
    fsBusyHint = '';
    if (fmodal.hidden) return;
    if (!r || !r.ok) {
      fmInfo = null;
      fmFsCode = (r && r.error) || 'fail';
      fmErrText = fmFsErrorText(r && r.error);
      fmPath.value = (r && r.dir) || dir || '';
      setFmFolderLabel(fmPath.value);
      fmHint.title = '';
      fmList.innerHTML = '<div class="fm-empty">' + esc(fmErrText) + '</div>';
      fsSel = null; updateFmButtons(); updatePreview();
      return;
    }
    fmFsCode = ''; fmErrText = '';
    fmInfo = r;
    fmPath.value = r.dir;
    setFmFolderLabel(r.dir);
    renderFmPlaces(r.places);
    renderFsList(r);
    fsSel = r.select || null;
    updateFmButtons();
    updatePreview();
  }
  // есть ли у открытого документа правки, не записанные в оригинал:
  // у HTML — черновик на сервере (page.saved) или автосохранение в пути, у Markdown — несохранённый текст в поле
  function unsavedInfo() {
    if (!page) return null;
    if (isMd()) return mdDirty ? { kind: 'md', name: page.name, path: page.path } : null;
    if (!frameDoc) return null;
    if (page.saved || savingNow || saveTimer) return { kind: 'html', name: page.name, path: page.path };
    return null;
  }
  function samePathKey(a, b) {
    return String(a || '').replace(/\//g, '\\').toLowerCase() === String(b || '').replace(/\//g, '\\').toLowerCase();
  }
  let umodalData = null;
  function closeUnsavedDialog() {
    umodalPending = null; umodalData = null;
    if (umodal) umodal.hidden = true;
  }
  function renderUnsavedDialog() {
    if (!umodalData) return;
    const u = umodalData.u, targetPath = umodalData.path;
    const targetName = String(targetPath || '').split(/[\\/]/).pop() || String(targetPath || '');
    const same = samePathKey(targetPath, u.path);
    if (umodalText) {
      umodalText.innerHTML = same
        ? L('Файл <b>' + esc(targetName) + '</b> уже открыт. В нём есть правки, не сохранённые в оригинал. При повторном открытии файл читается с диска заново, и эти правки пропадут.', 'The file <b>' + esc(targetName) + '</b> is already open and has changes not saved to the original. Reopening reads the file from disk again, and those changes will be lost.')
        : L('В файле <b>' + esc(u.name) + '</b> есть правки, не сохранённые в оригинал. Если открыть <b>' + esc(targetName) + '</b>, они не сохранятся и пропадут.', 'The file <b>' + esc(u.name) + '</b> has changes not saved to the original. If you open <b>' + esc(targetName) + '</b>, they will not be saved and will be lost.');
    }
    if (umodalFile) {
      umodalFile.innerHTML = '<b>' + L('Сейчас открыт:', 'Currently open:') + '</b> ' + esc(u.name) + ' — ' + esc(u.path) +
        (same ? '' : '<br><b>' + L('Открыть:', 'Open:') + '</b> ' + esc(targetName) + ' — ' + esc(targetPath));
    }
  }
  // предупреждение перед открытием файла, пока есть несохранённые в оригинал правки:
  // можно сохранить их в оригинал и открыть, открыть без сохранения (правки пропадут) или отменить открытие
  function openUnsavedDialog(targetPath) {
    const u = unsavedInfo(); if (!u || !umodal) return false;
    umodalPending = { path: targetPath };
    umodalData = { u, path: targetPath };
    renderUnsavedDialog();
    if (umodalSave) umodalSave.disabled = false;
    if (umodalDiscard) umodalDiscard.disabled = false;
    umodal.hidden = false;
    setTimeout(() => { try { umodalCancel.focus(); } catch {} }, 20);
    return true;
  }
  // Текст ошибки /__live/open: сервер присылает reason (код) и error (русский текст)
  const OPEN_ERR_EN = {
    'no-path': 'No file path specified',
    'not-found': 'File not found',
    'not-file': 'Not a file',
    'bad-ext-html': 'Only .html, .htm and .xhtml are supported',
    'bad-ext': 'Only .html, .htm, .xhtml and .md are supported',
    'too-big': 'The file is too large (over 6 MB)',
  };
  const OPEN_ERR_EN_BY_RU = {
    'Не указан путь к файлу': 'No file path specified',
    'Файл не найден': 'File not found',
    'Это не файл': 'Not a file',
    'Поддерживаются только .html, .htm и .xhtml': 'Only .html, .htm and .xhtml are supported',
    'Поддерживаются только .html, .htm, .xhtml и .md': 'Only .html, .htm, .xhtml and .md are supported',
    'Файл слишком большой (больше 6 МБ)': 'The file is too large (over 6 MB)',
  };
  function openErrorText(r) {
    if (lang !== 'en') return (r && r.error) || '';
    if (!r) return '';
    return OPEN_ERR_EN[r.reason] || OPEN_ERR_EN_BY_RU[r.error] || r.error || '';
  }
  async function resolveUnsavedOpen(action) {
    const pend = umodalPending; if (!pend) return;
    const target = pend.path;
    if (action === 'cancel') { closeUnsavedDialog(); return; }
    if (action === 'save') {
      if (umodalSave) umodalSave.disabled = true;
      if (umodalDiscard) umodalDiscard.disabled = true;
      const ok = await commitCurrentToOriginal();
      if (umodalSave) umodalSave.disabled = false;
      if (umodalDiscard) umodalDiscard.disabled = false;
      if (!ok) return;   // ошибка уже показана тостом; предупреждение остаётся открытым
      closeUnsavedDialog();
      await doOpenPath(target, false);
      return;
    }
    closeUnsavedDialog();
    await doOpenPath(target, true);
  }
  // явное открытие файла: всегда оригинал с диска (fresh), черновик выбранного файла отбрасывается;
  // discardCurrent — пользователь подтвердил «Открыть без сохранения» для прежнего файла
  async function doOpenPath(p, discardCurrent) {
    if (fmBusy) return;
    const prev = page;
    if (discardCurrent) {
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; }
      savingNow = false; saveSeq++;
    }
    fmBusy = true; updateFmButtons();
    let r = null;
    try {
      r = await (await fetch('/__live/open', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: p, fresh: true, clientId }),
      })).json();
    } catch {}
    fmBusy = false;
    if (!r || !r.ok) { fsBusyHint = openErrorText(r) || L('Не удалось открыть файл', 'Could not open the file'); updateFmButtons(); fsBusyHint = ''; if (!fmodal.hidden) loadRecent(); return; }
    // при переходе на другой файл черновик прежней страницы больше не нужен (для того же файла его уже сбросил fresh)
    if (discardCurrent && prev && prev.id && prev.id !== r.page) {
      try {
        await fetch('/__live/state-reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ page: prev.id, clientId }) });
      } catch {}
    }
    closeModal();
    rememberOpen(r.path || p);
    loadPage(r);
  }
  async function openPath(p) {
    if (!p || fmBusy || umodalPending) return;
    if (editingText) finishTextEdit(false);
    if (unsavedInfo()) { openUnsavedDialog(p); return; }
    await doOpenPath(p, false);
  }

  // ======================= переключение языка интерфейса =======================
  function refreshOpenDialogsForLang() {
    closeInfo();
    if (restoreBar && !restoreBar.hidden) renderRestoreText();
    if (vmodal && !vmodal.hidden) renderVersions();
    if (cmodalOpen) renderCommentTarget();
    if (umodal && !umodal.hidden) renderUnsavedDialog();
    if (fmodal && !fmodal.hidden) {
      applyFmPreviewState(); applyFmRecentState(); renderFmRecentView();
      if (fmInfo && fmInfo.ok) { renderFmPlaces(fmInfo.places); renderFsList(fmInfo); }
      else if (fmFsCode) { fmErrText = fmFsErrorText(fmFsCode); fmList.innerHTML = '<div class="fm-empty">' + esc(fmErrText) + '</div>'; }
      else if (!fmBusy) { fmList.innerHTML = '<div class="fm-empty">' + L('Загрузка…', 'Loading…') + '</div>'; }
      updateFmButtons();
      if (fmPreviewOn) { resetPreview(''); updatePreview(); } else resetPreview('');
    }
  }
  function applyLang() {
    applyStaticLang();
    langBtnState(btnLang);
    applyTheme(themeStored(), false);
    applyModeTexts();
    applyFmRecentState();
    applyFmPreviewState();
    if (prevHint) prevHint.textContent = (isMd() && mdMode === 'view') ? '' : L('обновляется по мере ввода', 'updates as you type');
    renderPalette();
    renderLayers();
    renderProps();
    renderComments();
    syncSnowPaths();
    setPolishUI();
    updateConnStatus();
    syncTop();
    refreshOpenDialogsForLang();
  }
  function setLang(next, save) {
    const l = next === 'en' ? 'en' : 'ru';
    if (save) { try { localStorage.setItem(LANG_KEY, l); } catch {} }
    if (l === lang) return;
    lang = l;
    applyLang();
  }

  // ======================= обработчики событий =======================
  if (btnLang) btnLang.addEventListener('click', () => { setLang(lang === 'en' ? 'ru' : 'en', true); });
  window.addEventListener('pointermove', onWindowMove);
  window.addEventListener('pointerup', onWindowUp);
  overlay.addEventListener('pointerdown', onOverlayDown);
  overlay.addEventListener('pointerleave', onOverlayLeave);
  overlay.addEventListener('dblclick', onOverlayDblClick);
  overlay.addEventListener('contextmenu', (e) => { if (mode === 'edit') e.preventDefault(); });
  overlay.addEventListener('wheel', onOverlayWheel, { passive: false });
  window.addEventListener('keydown', onKey);
  frame.addEventListener('load', onFrameLoad);
  window.addEventListener('resize', () => { layoutFrame(); if (mode === 'edit') updateBox(); });
  if (window.ResizeObserver) {
    try { new ResizeObserver(() => { layoutFrame(); }).observe(stageScroll); } catch {}
  }

  modeSeg.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-mode]'); if (!b) return;
    if (isMd()) setMdMode(b.dataset.mode); else setMode(b.dataset.mode);
  });
  deviceSeg.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-device]'); if (!b) return;
    device = b.dataset.device === 'mobile' ? 'mobile' : 'desktop';
    deviceSeg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset.device === device));
    zoomMode = 'fit'; zoomValue = 1;
    stageScroll.scrollLeft = 0; stageScroll.scrollTop = 0;
    layoutFrame();
    if (mode === 'edit') updateBox();
    renderProps();
  });
  btnUndo.addEventListener('click', undo);
  btnRedo.addEventListener('click', redo);
  if (btnResetAll) btnResetAll.addEventListener('click', resetAll);
  if (btnResetMenu) btnResetMenu.addEventListener('click', resetAll);
  if (btnSave) btnSave.addEventListener('click', (e) => { e.stopPropagation(); toggleSaveMenu(); });
  if (saveMenu) saveMenu.addEventListener('click', (e) => { if (e.target.closest('.saveitem')) closeSaveMenu(); }, true);
  if (btnSaveOrig) btnSaveOrig.addEventListener('click', saveOriginal);
  if (btnVersions) btnVersions.addEventListener('click', openVersions);
  if (vmodalClose) vmodalClose.addEventListener('click', closeVersions);
  if (vmodal) vmodal.addEventListener('pointerdown', (e) => { if (e.target === vmodal) closeVersions(); });
  if (vlist) vlist.addEventListener('click', (e) => {
    const b = e.target.closest('[data-vrestore]');
    if (b && !b.disabled) restoreVersion(b.dataset.vrestore);
  });
  if (restoreKeep) restoreKeep.addEventListener('click', hideRestoreBar);
  if (restoreOrig) restoreOrig.addEventListener('click', openOriginalFromRestore);
  btnExport.addEventListener('click', () => { if (isMd()) exportMd(); else exportHtml(); });
  btnExportJson.addEventListener('click', exportJson);
  if (btnPalette) btnPalette.addEventListener('click', (e) => { e.stopPropagation(); togglePalPop(); });
  if (palPop) palPop.addEventListener('click', (e) => {
    const sw = e.target && e.target.closest ? e.target.closest('.pswatch[data-theme]') : null;
    if (!sw) return;
    applyTheme(sw.dataset.theme, true);
    closePalPop();
  });
  // клик мимо меню «Сохранить» и палитры (в т.ч. по оверлею и панелям) — закрыть
  window.addEventListener('pointerdown', (e) => {
    if (saveMenu && !saveMenu.hidden && !(saveWrap && e.target && saveWrap.contains(e.target))) closeSaveMenu();
    if (palPop && !palPop.hidden && !(palWrap && e.target && palWrap.contains(e.target))) closePalPop();
  }, true);
  window.addEventListener('resize', () => { closeSaveMenu(); closePalPop(); });
  btnPolish.addEventListener('click', (e) => { if (e.shiftKey) requestPolish(); else autoAlign(); });
  btnComment.addEventListener('click', openCommentModal);
  btnSelectAll.addEventListener('click', selectAllVisible);

  // «Замечания» и окно комментария
  cmtsEl.addEventListener('click', (e) => {
    const rq = e.target.closest('[data-reqact]');
    if (rq) { requestAction(rq.dataset.reqact); return; }
    const del = e.target.closest('[data-cdel]');
    if (del) { deleteComment(del.dataset.cdel); return; }
    const send = e.target.closest('#cmtsSend');
    if (send && !send.disabled) { sendComments(); return; }
    const copy = e.target.closest('#cmtsCopy');
    if (copy && !copy.disabled) copyComments();
  });
  $('#cmodalSave').addEventListener('click', saveComment);
  $('#cmodalCancel').addEventListener('click', closeCommentModal);
  cmodal.addEventListener('pointerdown', (e) => { if (e.target === cmodal) closeCommentModal(); });
  // окно «есть несохранённые в оригинал правки» (перед открытием файла)
  if (umodalCancel) umodalCancel.addEventListener('click', () => closeUnsavedDialog());
  if (umodalDiscard) umodalDiscard.addEventListener('click', () => resolveUnsavedOpen('discard'));
  if (umodalSave) umodalSave.addEventListener('click', () => resolveUnsavedOpen('save'));
  if (umodal) umodal.addEventListener('pointerdown', (e) => { if (e.target === umodal) closeUnsavedDialog(); });

  // узкие окна: шторки «Добавить» и «Свойства», нижняя панель действий
  btnAddMobile.addEventListener('click', () => setDrawer('left', !drawer.left));
  btnPropsMobile.addEventListener('click', () => setDrawer('right', !drawer.right));
  $$('[data-close]').forEach((b) => b.addEventListener('click', () => setDrawer(b.dataset.close, false)));
  selbar.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-sb]'); if (!b) return;
    if (b.dataset.sb === 'props') setDrawer('right', true);
    else if (b.dataset.sb === 'dup') duplicateSelection();
    else if (b.dataset.sb === 'del') deleteSelection();
  });
  if (narrowMQ.addEventListener) narrowMQ.addEventListener('change', onNarrowChange);
  else if (narrowMQ.addListener) narrowMQ.addListener(onNarrowChange);

  // масштаб: кнопки −/+, ввод процентов, «По размеру»
  zoomIn.addEventListener('click', () => zoomStep(1));
  zoomOut.addEventListener('click', () => zoomStep(-1));
  zoomFit.addEventListener('click', fitZoom);
  zoomVal.addEventListener('focus', () => { try { zoomVal.select(); } catch {} });
  zoomVal.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); zoomVal.blur(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); zoomVal.value = String(Math.round(scale * 100)); zoomVal.blur(); }
  });
  zoomVal.addEventListener('blur', commitZoomInput);

  // палитра «Добавить»
  paletteEl.addEventListener('click', (e) => {
    const b = e.target.closest('.pal'); if (!b || !frameDoc) return;
    if (mode !== 'edit') setMode('edit');
    addElement(b.dataset.type);
  });
  // дерево слоёв
  layersEl.addEventListener('click', (e) => {
    const row = e.target.closest('.layer'); if (!row) return;
    const el = layerEls[+row.dataset.i]; if (!el || !el.isConnected) { renderLayers(); return; }
    const btn = e.target.closest('button');
    const act = btn && btn.dataset.act;
    if (!act) {
      if (mode !== 'edit' && frameDoc) setMode('edit');
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        if (selection.has(el)) selection.delete(el); else { selection.add(el); expandTo(el); }
        afterChange();
      } else selectFromTree(el);
      if (isNarrow()) { setDrawer('left', false); setDrawer('right', true); }
      return;
    }
    if (act === 'toggle') { if (expanded.has(el)) expanded.delete(el); else expanded.add(el); renderLayers(); return; }
    if (act === 'eye') { toggleHidden(el); return; }
    if (act === 'up') { moveLayer(el, -1); return; }
    if (act === 'down') { moveLayer(el, 1); return; }
    if (act === 'del') { deleteEl(el); return; }
  });
  // действия над выбранным
  actbarEl.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]'); if (!b || b.disabled) return;
    if (!selEls().length) return;
    const act = b.dataset.act;
    if (act === 'dup') duplicateSelection();
    else if (act === 'front') reorderSelection('front');
    else if (act === 'back') reorderSelection('back');
    else if (act === 'del') deleteSelection();
  });
  propsEl.addEventListener('click', onPropsClick);
  propsEl.addEventListener('input', onPropsInput);
  propsEl.addEventListener('change', onPropsChange);

  // значки «i»: перехватываем клик/Enter раньше остальных обработчиков
  document.addEventListener('click', (e) => {
    const t = e.target && e.target.closest ? e.target.closest('[data-info]') : null;
    if (t) { e.preventDefault(); e.stopPropagation(); closeSaveMenu(); closePalPop(); openInfo(t, t.dataset.info); return; }
    if (infoPop) closeInfo();
  }, true);
  window.addEventListener('keydown', (e) => {
    const t = e.target && e.target.closest ? e.target.closest('[data-info]') : null;
    if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); closeSaveMenu(); closePalPop(); openInfo(t, t.dataset.info); return; }
    if (e.key === 'Escape' && palPop && !palPop.hidden) { e.preventDefault(); e.stopPropagation(); closePalPop(); return; }
    if (e.key === 'Escape' && saveMenu && !saveMenu.hidden) { e.preventDefault(); e.stopPropagation(); closeSaveMenu(); return; }
    if (e.key === 'Escape' && infoPop) { e.preventDefault(); e.stopPropagation(); closeInfo(); }
  }, true);
  document.addEventListener('scroll', () => { if (infoPop) closeInfo(); if (saveMenu && !saveMenu.hidden) closeSaveMenu(); if (palPop && !palPop.hidden) closePalPop(); }, true);
  propsEl.addEventListener('scroll', () => { if (infoPop) closeInfo(); }, true);

  // диалог «Открыть»
  btnOpen.addEventListener('click', openModal);
  $('#fmClose').addEventListener('click', closeModal);
  fmodal.addEventListener('pointerdown', (e) => { if (e.target === fmodal) closeModal(); });
  $('#fmGo').addEventListener('click', () => loadFs(fmPath.value.trim()));
  fmPath.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); loadFs(fmPath.value.trim()); } });
  fmOpen.addEventListener('click', () => { if (fsSel && !fmBusy) openPath(fsSel); });
  fmPlaces.addEventListener('click', (e) => {
    const b = e.target.closest('.fplace'); if (!b) return;
    const pl = (fmPlaces._places || [])[+b.dataset.place];
    if (pl) { fsSel = null; loadFs(pl.path); }
  });
  fmList.addEventListener('click', (e) => {
    const row = e.target.closest('.fm-item'); if (!row) return;
    if (row.dataset.kind === 'dir') { fsSel = null; loadFs(row.dataset.path); return; }
    // предпросмотр выключен — файл открывается сразу, без миниатюры и скрытого браузера
    if (!fmPreviewOn) { fsSel = row.dataset.path; openPath(row.dataset.path); return; }
    fsSel = row.dataset.path;
    fmList.querySelectorAll('.fm-item.sel').forEach((x) => x.classList.remove('sel'));
    row.classList.add('sel');
    updateFmButtons();
    updatePreview();
  });
  if (fmPrevToggle) fmPrevToggle.addEventListener('click', () => setFmPreview(!fmPreviewOn, true));
  fmList.addEventListener('dblclick', (e) => {
    const row = e.target.closest('.fm-item'); if (!row) return;
    if (row.dataset.kind === 'file') openPath(row.dataset.path);
    else if (row.dataset.kind === 'dir') loadFs(row.dataset.path);
  });
  // панель «Последние»: клик по файлу — открыть (с той же проверкой несохранённых правок), кнопка — свернуть/развернуть
  if (fmRecentList) fmRecentList.addEventListener('click', (e) => {
    const it = e.target.closest('.fm-recent-item'); if (!it) return;
    openPath(it.dataset.path);
  });
  if (fmRecentToggle) fmRecentToggle.addEventListener('click', () => {
    fmRecentOpen = !fmRecentOpen;
    try { localStorage.setItem('live_fm_recent', fmRecentOpen ? '1' : '0'); } catch {}
    applyFmRecentState();
  });

  // редактор Markdown: ввод, панель форматирования, синхронная прокрутка, разделитель колонок
  if (mdSrc) {
    mdSrc.addEventListener('input', onMdInput);
    bindMdSync(mdSrc, mdPrev);
    bindMdSync(mdPrev, mdSrc);
    const mdTools = $('.mdtools');
    if (mdTools) mdTools.addEventListener('click', (e) => {
      const b = e.target.closest('.mdtool'); if (!b) return;
      const k = b.dataset.md;
      if (k === 'b') mdWrapSel('**', '**');
      else if (k === 'i') mdWrapSel('*', '*');
      else if (k === 'code') mdWrapSel('`', '`');
      else if (k === 'h') mdPrefixLines('## ');
      else if (k === 'ul') mdPrefixLines('- ');
      else if (k === 'link') mdWrapSel('[', '](https://)');
      else if (k === 'table') mdWrapSel(L('\n| Столбец 1 | Столбец 2 |\n|---|---|\n| ', '\n| Column 1 | Column 2 |\n|---|---|\n| '), ' |  |\n');
    });
    // разделитель колонок: тянется мышью/пальцем, двойной клик — вернуть 42 / 58
    mdSplit.addEventListener('pointerdown', (e) => {
      if (!isMd() || mdStage.classList.contains('view')) return;
      e.preventDefault();
      mdDrag = { x: e.clientX, w: mdSrcPane.getBoundingClientRect().width };
      mdSplit.classList.add('drag');
      document.body.style.userSelect = 'none';
      try { mdSplit.setPointerCapture(e.pointerId); } catch (_) {}
    });
    mdSplit.addEventListener('pointermove', (e) => {
      if (!mdDrag) return;
      const sw = mdStage.clientWidth;
      const usable = sw - mdSplit.offsetWidth;
      const min = Math.max(180, usable * 0.25), max = usable * 0.72;
      const w = Math.max(min, Math.min(max, mdDrag.w + (e.clientX - mdDrag.x)));
      mdSrcPane.style.width = (w / sw * 100).toFixed(2) + '%';
      requestAnimationFrame(resyncMd);
    });
    const endMdDrag = (e) => {
      if (!mdDrag) return;
      mdDrag = null;
      mdSplit.classList.remove('drag');
      document.body.style.userSelect = '';
      try { mdSplit.releasePointerCapture(e.pointerId); } catch (_) {}
    };
    mdSplit.addEventListener('pointerup', endMdDrag);
    mdSplit.addEventListener('pointercancel', endMdDrag);
    mdSplit.addEventListener('dblclick', () => {
      mdSrcPane.style.width = '';
      requestAnimationFrame(resyncMd);
    });
  }

  // открыть файл из адресной строки: /?open=<путь> — так запускает файл команда «ui-ai-editor open …»;
  // fresh=1 (его ставит CLI) — открыть оригинал с диска; без fresh (?open= после открытия в редакторе
  // или путь из localStorage) — восстановление вкладки: черновик подставляется, документ не пропадает при F5.
  const LAST_OPEN_KEY = 'live_last_open';
  function rememberOpen(pathToFile) {
    // именно window.history: в этом файле есть своя переменная history (история правок);
    // адрес без fresh — чтобы обновление страницы (F5) возвращало документ вместе с черновиком
    try { window.history.replaceState(null, '', location.pathname + '?open=' + encodeURIComponent(pathToFile) + location.hash); } catch {}
    try { localStorage.setItem(LAST_OPEN_KEY, pathToFile); } catch {}
  }
  async function openFromQuery() {
    let p = '', fresh = false, fromQuery = false;
    try {
      const q = new URLSearchParams(location.search);
      p = (q.get('open') || '').trim();
      fresh = q.get('fresh') === '1';
    } catch {}
    if (p) fromQuery = true;
    if (!p) { try { p = String(localStorage.getItem(LAST_OPEN_KEY) || '').trim(); } catch {} }
    if (!p) return;
    let r = null;
    try { r = await (await fetch('/__live/open', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: p, fresh, clientId }) })).json(); } catch {}
    if (r && r.ok) {
      rememberOpen(r.path || p);
      loadPage(r);
      // после запуска/обновления вернули черновик — сообщаем и даём выбор: продолжить с ним или открыть оригинал
      if (r.kind !== 'md' && r.saved && !fresh) showRestoreBar(r);
      return;
    }
    if (fromQuery) toast(openErrorText(r) || L('Не удалось открыть файл', 'Could not open the file'));
    else { try { localStorage.removeItem(LAST_OPEN_KEY); } catch {} }
  }

  // старт
  applyStaticLang();
  langBtnState(btnLang);
  applyTheme(themeStored(), false);
  applyModeTexts();
  applyFmRecentState();
  applyFmPreviewState();
  renderPalette(); renderLayers(); syncTop(); renderProps(); renderComments(); syncSnowPaths(); updateConnStatus();
  if (document.fonts && document.fonts.ready) { try { document.fonts.ready.then(syncSnowPaths); } catch {} }
  if (typeof ResizeObserver === 'function') {
    try {
      const snowRO = new ResizeObserver(() => syncSnowPaths());
      snowRO.observe(cmtsEl);
      const editModeBtn = modeSeg.querySelector('button[data-mode="edit"]');
      if (editModeBtn) snowRO.observe(editModeBtn);
    } catch {}
  }
  openFromQuery();
})();
