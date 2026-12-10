/* Progressive enhancement: links and details remain native HTML controls. */
(() => {
  const phoneLayout = window.matchMedia('(width < 48rem)');

  function mobilePreference(key, title, icon, choices) {
    const values = choices.map(([value, label, language]) => (
      `<span data-mobile-value="${value}"${language ? ` lang="${language}" translate="no"` : ''} hidden>${label}</span>`
    )).join('');
    const options = choices.map(([value, label, language]) => `
      <label class="mobile-menu__option">
        <span${language ? ` lang="${language}" translate="no"` : ''}>${label}</span>
        <input type="radio" name="mobile-menu-${key}" value="${value}">
      </label>`).join('');
    return `<details class="mobile-menu__setting">
      <summary class="mobile-menu__summary">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true">${icon}</svg>
        <span id="mobile-menu-${key}-label">${title}</span>
        <span class="mobile-menu__value">${values}</span>
      </summary>
      <div class="mobile-menu__options" role="group" aria-labelledby="mobile-menu-${key}-label">${options}</div>
    </details>`;
  }

  function installMobileMenu() {
    const header = document.querySelector('.site-header .site-header__inner');
    const navigation = header?.querySelector(':scope > .site-navigation');
    const login = header?.querySelector(':scope > .site-header__login');
    const isAdmin = navigation?.classList.contains('admin-navigation');
    const account = header?.querySelector(isAdmin
      ? ':scope > .account-menu'
      : ':scope > :is(.account-menu--student, .account-menu--lecturer)');
    const nav = navigation?.querySelector(':scope > .main-nav');
    const toggle = navigation?.querySelector(':scope > summary');
    const preferences = header?.querySelector(':scope > .site-preferences');
    const themeToggle = preferences?.querySelector('.theme-toggle');
    const languageToggle = preferences?.querySelector('.language-toggle');
    const accountDetails = account?.querySelector('.account-menu__disclosure');
    const accountSummary = accountDetails?.querySelector('summary');
    if (!nav || !toggle || !themeToggle || !languageToggle || (!login && !accountSummary)) return;

    const accountNext = account?.nextSibling;
    const loginNext = login?.nextSibling;
    const preferenceNext = preferences.nextSibling;
    const expandedLayout = window.matchMedia(isAdmin ? '(width >= 75rem)' : account?.classList.contains('account-menu--lecturer') ? '(width >= 80rem)' : '(width >= 68rem)');
    const accountLabel = document.createElement('span');
    accountLabel.className = 'mobile-menu__account-label';
    accountLabel.textContent = isAdmin ? 'Tài khoản quản trị' : 'Tài khoản';
    accountLabel.setAttribute('aria-hidden', 'true');
    const closeIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    closeIcon.classList.add('mobile-menu__close-icon');
    closeIcon.setAttribute('viewBox', '0 0 24 24');
    closeIcon.setAttribute('aria-hidden', 'true');
    closeIcon.innerHTML = '<path d="m6 6 12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>';

    const notifications = isAdmin || login ? nav.querySelector('a[href$="thong-bao.html"]') : null;
    const notificationShortcut = notifications?.cloneNode();
    if (notificationShortcut) {
      notificationShortcut.className = 'mobile-menu__notification';
      notificationShortcut.removeAttribute('aria-current');
      notificationShortcut.setAttribute('aria-label', 'Thông báo');
      notificationShortcut.hidden = Boolean(login);
      notificationShortcut.innerHTML = `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21a2 2 0 0 0 4 0"/>
      </svg>`;
    }

    const backdrop = document.createElement('div');
    backdrop.className = 'mobile-menu__backdrop';
    backdrop.setAttribute('aria-hidden', 'true');

    const panel = document.createElement('div');
    panel.className = 'mobile-menu__panel';
    panel.innerHTML = `<div class="mobile-menu__settings">
      ${mobilePreference('theme', 'Giao diện', '<path d="M20.9 13.3a9 9 0 0 1-10.2-10.2 9 9 0 1 0 10.2 10.2Z"/>', [['light', 'Sáng'], ['dark', 'Tối']])}
      ${mobilePreference('language', 'Ngôn ngữ', '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>', [['vi', 'Tiếng Việt', 'vi'], ['en', 'English', 'en']])}
    </div>`;
    const settings = panel.firstElementChild;
    const [themeDetails, languageDetails] = settings.children;
    const disclosures = () => [...settings.querySelectorAll(':scope > details, :scope > .account-menu > details')];
    const publicAccount = () => header.querySelector('.account-menu--public');
    const root = document.documentElement;

    function syncPublicSession() {
      if (!login || !navigation.classList.contains('site-navigation--mobile')) return;
      const menu = publicAccount();
      if (menu && menu.parentElement !== settings) settings.prepend(menu);
      if (notificationShortcut) {
        const restoreFocus = notificationShortcut === document.activeElement;
        notificationShortcut.hidden = !menu || menu.hidden;
        if (restoreFocus && notificationShortcut.hidden) login.focus({ preventScroll: true });
      }
    }

    function syncPreferences() {
      const theme = root.dataset.theme === 'dark' ? 'dark' : 'light';
      const language = root.lang === 'en' ? 'en' : 'vi';
      for (const [details, value] of [[themeDetails, theme], [languageDetails, language]]) {
        for (const option of details.querySelectorAll('input')) option.checked = option.value === value;
        for (const label of details.querySelectorAll('[data-mobile-value]')) label.hidden = label.dataset.mobileValue !== value;
      }
    }

    const preferenceObserver = new MutationObserver(syncPreferences);
    settings.addEventListener('change', (event) => {
      const option = event.target;
      if (option.name === 'mobile-menu-theme' && option.value !== root.dataset.theme) themeToggle.click();
      if (option.name === 'mobile-menu-language' && option.value !== root.lang) languageToggle.click();
      syncPreferences();
    });

    settings.addEventListener('toggle', (event) => {
      const open = event.target;
      const sections = disclosures();
      if (!open.open || !sections.includes(open)) return;
      for (const other of sections) if (other !== open) other.open = false;
    }, true);
    if (login) header.addEventListener('ie104:public-session-updated', syncPublicSession);

    const closeMenu = (restoreFocus = false) => {
      navigation.open = false;
      if (restoreFocus) toggle.focus({ preventScroll: true });
    };
    backdrop.addEventListener('click', () => closeMenu(true));
    preferences.addEventListener('click', (event) => {
      if (phoneLayout.matches && navigation.open && event.target.closest('.notification-bell, .mobile-menu__notification')) closeMenu();
    });
    document.addEventListener('focusin', (event) => {
      // Radio labels can give the body transient focus before forwarding the tap.
      if (phoneLayout.matches && navigation.open && event.target !== document.body && !navigation.contains(event.target)) {
        closeMenu();
      }
    });
    navigation.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !phoneLayout.matches || !navigation.open) return;
      event.preventDefault();
      closeMenu(true);
    });
    navigation.addEventListener('toggle', () => {
      if (!phoneLayout.matches) return;
      if (navigation.open) {
        preferences.querySelector('.notification-inbox')?.hidePopover?.();
      } else {
        for (const details of [...disclosures(), ...nav.querySelectorAll('details[open]')]) details.open = false;
        panel.scrollTop = 0;
      }
    });

    function setPhoneLayout() {
      const focused = document.activeElement;
      const publicMenu = login ? publicAccount() : null;
      const focusedAccount = (account || publicMenu)?.contains(focused);
      if (phoneLayout.matches) {
        const keepFocus = nav.contains(focused) || focusedAccount;
        if (accountSummary) {
          accountSummary.insertBefore(accountLabel, accountSummary.querySelector('.account-menu__chevron'));
          settings.prepend(account);
        }
        panel.prepend(nav);
        navigation.append(backdrop, panel);
        toggle.prepend(closeIcon);
        header.insertBefore(preferences, navigation);
        if (login) header.insertBefore(login, navigation);
        if (notificationShortcut) preferences.append(notificationShortcut);
        navigation.classList.add('site-navigation--mobile');
        header.classList.add('site-header__inner--mobile-menu');
        navigation.open = Boolean(keepFocus);
        syncPublicSession();
        syncPreferences();
        preferenceObserver.observe(root, { attributes: true, attributeFilter: ['data-theme', 'lang'] });
        if (keepFocus || focused === login) focused.focus({ preventScroll: true });
        if ([themeToggle, languageToggle].includes(focused)) toggle.focus({ preventScroll: true });
      } else if (navigation.classList.contains('site-navigation--mobile')) {
        const focusTheme = themeDetails.contains(focused);
        const focusLanguage = languageDetails.contains(focused);
        const wasInNav = nav.contains(focused);
        preferenceObserver.disconnect();
        accountLabel.remove();
        closeIcon.remove();
        notificationShortcut?.remove();
        if (account) header.insertBefore(account, accountNext);
        if (login) {
          header.insertBefore(login, loginNext?.parentNode === header ? loginNext : null);
          if (publicMenu) {
            login.after(publicMenu);
            if (!focusedAccount) publicMenu.querySelector('details').open = false;
          }
        }
        header.insertBefore(preferences, preferenceNext);
        navigation.append(nav);
        panel.remove();
        backdrop.remove();
        navigation.classList.remove('site-navigation--mobile');
        header.classList.remove('site-header__inner--mobile-menu');
        const expandedNav = expandedLayout.matches;
        navigation.open = expandedNav || wasInNav;
        if (wasInNav || focusedAccount || focused === login) focused.focus({ preventScroll: true });
        if (focusTheme) themeToggle.focus({ preventScroll: true });
        if (focusLanguage) languageToggle.focus({ preventScroll: true });
        if (expandedNav && (focused === toggle || focused === notificationShortcut)) {
          nav.querySelector('[aria-current="page"], .main-nav__link')?.focus({ preventScroll: true });
        } else if (focused === notificationShortcut) {
          toggle.focus({ preventScroll: true });
        }
        themeDetails.open = languageDetails.open = false;
      }
    }

    phoneLayout.addEventListener('change', setPhoneLayout);
    setPhoneLayout();
  }

  document.addEventListener('DOMContentLoaded', installMobileMenu, { once: true });

  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest('.main-nav a[aria-current="page"], .mobile-nav a[aria-current="page"]');
    if (!link || link.target || link.hasAttribute('download') || link.href !== location.href) return;
    if (link.closest('.admin-navigation:not(.site-navigation--mobile)')) return;
    event.preventDefault();
    const menu = link.closest('.mobile-nav__disclosure, .site-navigation--mobile') ||
      (window.matchMedia('(width < 80rem)').matches &&
        link.closest('.site-navigation:has(~ .account-menu--lecturer)'));
    if (menu) {
      menu.open = false;
      menu.querySelector('summary')?.focus({ preventScroll: true });
    }
  });

  document.querySelectorAll('[data-nav-indicator]').forEach((nav) => {
    const tabs = [...nav.querySelectorAll('.main-nav__list > .main-nav__item > .main-nav__link, .main-nav__list > .main-nav__item > details > .main-nav__label')];
    if (!tabs.length || nav.dataset.indicatorInitialized) return;
    let indicator = nav.querySelector(':scope > .main-nav__indicator');
    if (!indicator) {
      indicator = document.createElement('span');
      indicator.className = 'main-nav__indicator';
      indicator.setAttribute('aria-hidden', 'true');
      nav.append(indicator);
    }

    const menu = nav.closest('.site-navigation');
    const lecturerNavigation = nav.closest('.site-header')?.querySelector('.account-menu--lecturer');
    const compact = window.matchMedia(lecturerNavigation ? '(width < 80rem)' : '(max-width: 67.99rem)');
    let hovered = null;
    let pendingTab = null;
    let layoutFrame = 0;

    const tabFor = (element) => tabs.find((tab) =>
      tab === element || tab.contains(element) ||
      (tab.matches('summary') && tab.parentElement.contains(element))
    );
    const focused = () => tabFor(document.activeElement);
    const current = () => tabFor(nav.querySelector('[aria-current="page"]') || nav.querySelector('[aria-current]:not([aria-current="false"])'));

    const moveTo = (tab) => {
      if (compact.matches || !tab) {
        nav.classList.remove('main-nav--indicator-visible');
        return;
      }
      const navRect = nav.getBoundingClientRect();
      const tabRect = tab.getBoundingClientRect();
      if (!navRect.width || !tabRect.width) {
        nav.classList.remove('main-nav--indicator-visible');
        return;
      }
      const style = getComputedStyle(tab);
      const leftInset = parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth);
      const rightInset = parseFloat(style.paddingRight) + parseFloat(style.borderRightWidth);
      const text = tab.querySelector('.main-nav__text') || tab.querySelector(':scope > span');
      const textRect = text?.getBoundingClientRect();
      // Span excludes padding and the dropdown arrow; fallback subtracts tab insets.
      const x = (textRect ? textRect.left : tabRect.left + leftInset) - navRect.left - nav.clientLeft + nav.scrollLeft;
      const width = textRect ? textRect.width : tabRect.width - leftInset - rightInset;
      nav.style.setProperty('--indicator-x', `${x}px`);
      nav.style.setProperty('--indicator-width', `${Math.max(0, width)}px`);
      nav.classList.add('main-nav--indicator-visible');
    };

    const scheduleMove = (tab) => {
      pendingTab = tab;
      if (layoutFrame) return;
      layoutFrame = requestAnimationFrame(() => {
        layoutFrame = 0;
        moveTo(pendingTab);
      });
    };
    const refresh = () => scheduleMove(hovered || focused() || current());

    tabs.forEach((tab) => {
      tab.addEventListener('pointerenter', () => { hovered = tab; scheduleMove(tab); });
      tab.addEventListener('pointerdown', () => scheduleMove(tab));
    });
    nav.addEventListener('pointerleave', () => { hovered = null; refresh(); });
    nav.addEventListener('focusin', () => scheduleMove(focused() || current()));
    nav.addEventListener('focusout', () => {
      queueMicrotask(() => scheduleMove(focused() || hovered || current()));
    });

    const setLayout = () => {
      hovered = null;
      if (menu) {
        // A focused desktop item remains reachable when resizing into the menu.
        menu.open = !compact.matches || nav.contains(document.activeElement);
      }
      refresh();
    };
    compact.addEventListener('change', setLayout);
    window.addEventListener('resize', refresh, { passive: true });
    nav.addEventListener('scroll', refresh, { passive: true });
    menu?.addEventListener('toggle', refresh);
    menu?.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !compact.matches || !menu.open) return;
      event.preventDefault();
      menu.open = false;
      menu.querySelector('summary')?.focus({ preventScroll: true });
    });

    if ('ResizeObserver' in window) {
      const observer = new ResizeObserver(refresh);
      observer.observe(nav);
      tabs.forEach((tab) => observer.observe(tab.querySelector('.main-nav__text') || tab));
    }
    const mutations = new MutationObserver(refresh);
    mutations.observe(nav, { subtree: true, attributes: true, attributeFilter: ['aria-current'], childList: true, characterData: true });
    document.fonts?.ready.then(refresh);
    document.fonts?.addEventListener('loadingdone', refresh);

    if (menu && menu.dataset.navigationCompact !== String(compact.matches)) setLayout();
    moveTo(current());
    nav.dataset.indicatorInitialized = 'true';
    nav.classList.add('main-nav--enhanced');
    // Commit the initial geometry without a transition, then enable motion.
    indicator.getBoundingClientRect();
    requestAnimationFrame(() => nav.classList.add('main-nav--indicator-ready'));
  });
})();
