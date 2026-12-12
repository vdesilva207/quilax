(function () {
  'use strict';

  var CONFIG = {
    appStoreUrl: 'https://apps.apple.com/app/quilax',
    playStoreUrl: 'https://play.google.com/store/apps/details?id=com.quilax.app',
    langKey: 'language',
    fallbackLang: 'es',
    openTimeoutMs: 2200,
  };

  var QUIZ_COPY = {
    es: {
      badge: 'Invitación a un quiz en vivo',
      title: 'Te esperan en Quilax',
      subtitle: 'Abre la app para unirte al mismo reloj, las mismas preguntas y el bote.',
      open: 'Abrir en Quilax',
      storeIos: 'Descargar en App Store',
      storeAndroid: 'Descargar en Google Play',
      storeDesktop: 'Descargar la app',
      quizLabel: 'Quiz #{{id}}',
      note: 'Si ya tienes Quilax instalado, el botón abre el quiz directamente.',
    },
    en: {
      badge: 'Live quiz invite',
      title: 'You’re invited on Quilax',
      subtitle: 'Open the app to join the same clock, the same questions, and the pot.',
      open: 'Open in Quilax',
      storeIos: 'Download on the App Store',
      storeAndroid: 'Get it on Google Play',
      storeDesktop: 'Download the app',
      quizLabel: 'Quiz #{{id}}',
      note: 'If Quilax is already installed, the button opens the quiz directly.',
    },
  };

  function isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function isAndroid() {
    return /Android/i.test(navigator.userAgent);
  }

  function isMobile() {
    return isIOS() || isAndroid();
  }

  function detectLanguage() {
    var saved = localStorage.getItem(CONFIG.langKey);
    if (saved && (QUIZ_COPY[saved] || (window.QUILAX_LOCALES && window.QUILAX_LOCALES[saved]))) {
      return saved;
    }
    var browser = (navigator.language || navigator.userLanguage || '').slice(0, 2).toLowerCase();
    if (QUIZ_COPY[browser] || (window.QUILAX_LOCALES && window.QUILAX_LOCALES[browser])) return browser;
    return CONFIG.fallbackLang;
  }

  function copyFor(lang) {
    return QUIZ_COPY[lang] || QUIZ_COPY.en || QUIZ_COPY.es;
  }

  function parseQuizId() {
    var path = window.location.pathname || '';
    var match = path.match(/\/quiz\/([^/?#]+)/i);
    if (match && match[1] && match[1] !== 'index.html') return decodeURIComponent(match[1]);
    var params = new URLSearchParams(window.location.search || '');
    return params.get('id') || params.get('quizId') || '';
  }

  function deepLinkFor(quizId) {
    if (!quizId) return 'quilax://open';
    return 'quilax://quiz/' + encodeURIComponent(String(quizId));
  }

  function androidIntent(quizId) {
    var path = quizId ? 'quiz/' + encodeURIComponent(String(quizId)) : 'open';
    return (
      'intent://' +
      path +
      '#Intent;scheme=quilax;package=com.quilax.app;S.browser_fallback_url=' +
      encodeURIComponent(CONFIG.playStoreUrl) +
      ';end'
    );
  }

  function applyCopy(lang, quizId) {
    var c = copyFor(lang);
    document.documentElement.lang = lang;
    document.title = 'Quilax — ' + c.title;

    var badge = document.getElementById('invite-badge');
    var title = document.getElementById('invite-title');
    var subtitle = document.getElementById('invite-subtitle');
    var note = document.getElementById('invite-note');
    var openBtn = document.getElementById('cta-open-quiz');
    var store = document.getElementById('cta-store');
    var label = document.getElementById('invite-quiz-label');

    if (badge) badge.textContent = c.badge;
    if (title) title.textContent = c.title;
    if (subtitle) subtitle.textContent = c.subtitle;
    if (note) note.textContent = c.note;
    if (openBtn) openBtn.textContent = c.open;

    if (store) {
      if (isIOS()) {
        store.href = CONFIG.appStoreUrl;
        store.textContent = c.storeIos;
      } else if (isAndroid()) {
        store.href = CONFIG.playStoreUrl;
        store.textContent = c.storeAndroid;
      } else {
        store.href = CONFIG.appStoreUrl;
        store.textContent = c.storeDesktop;
      }
    }

    if (label) {
      if (quizId) {
        label.hidden = false;
        label.textContent = c.quizLabel.replace('{{id}}', String(quizId));
      } else {
        label.hidden = true;
      }
    }

    var langSelect = document.getElementById('lang-select');
    if (langSelect) langSelect.value = lang;
  }

  function openQuiz(quizId) {
    if (!isMobile()) {
      window.open(CONFIG.appStoreUrl, '_blank', 'noopener,noreferrer');
      return;
    }

    var storeUrl = isIOS() ? CONFIG.appStoreUrl : CONFIG.playStoreUrl;
    var hidden = false;

    function onHide() {
      hidden = true;
    }

    document.addEventListener('visibilitychange', function handler() {
      if (document.visibilityState === 'hidden') {
        onHide();
        document.removeEventListener('visibilitychange', handler);
      }
    });

    window.addEventListener(
      'blur',
      function onBlur() {
        onHide();
        window.removeEventListener('blur', onBlur);
      },
      { once: true },
    );

    if (isIOS()) {
      window.location.href = deepLinkFor(quizId);
      setTimeout(function () {
        if (!hidden && document.visibilityState === 'visible') {
          window.location.href = storeUrl;
        }
      }, CONFIG.openTimeoutMs);
      return;
    }

    window.location.href = androidIntent(quizId);
    setTimeout(function () {
      if (!hidden && document.visibilityState === 'visible') {
        window.location.href = CONFIG.playStoreUrl;
      }
    }, CONFIG.openTimeoutMs);
  }

  function init() {
    var lang = detectLanguage();
    var quizId = parseQuizId();
    var year = document.getElementById('year');
    if (year) year.textContent = String(new Date().getFullYear());

    applyCopy(lang, quizId);

    var langSelect = document.getElementById('lang-select');
    if (langSelect) {
      langSelect.addEventListener('change', function (e) {
        lang = e.target.value;
        localStorage.setItem(CONFIG.langKey, lang);
        applyCopy(lang, quizId);
      });
    }

    var openBtn = document.getElementById('cta-open-quiz');
    if (openBtn) {
      openBtn.addEventListener('click', function () {
        openQuiz(quizId);
      });
    }

    // Mobile: try deep link once when arriving from a share.
    if (isMobile() && quizId) {
      setTimeout(function () {
        openQuiz(quizId);
      }, 400);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
