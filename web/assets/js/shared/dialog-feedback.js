(() => {
  // Decorate existing success dialogs only; never infer success from a click or a message.
  const successes = 'dialog.success-dialog, dialog.student-operation-success, dialog.profile-success-dialog, dialog.invitation-dialog--success, dialog.contact-result';
  function decorate() {
    document.querySelectorAll(successes).forEach(dialog => {
      if (dialog.classList.contains('operation-feedback')) return;
      dialog.classList.add('operation-feedback');
      const icon = document.createElement('span');
      icon.className = 'operation-feedback__check';
      icon.setAttribute('aria-hidden', 'true');
      icon.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4 4L19 6"/></svg>';
      dialog.prepend(icon);
    });
  }
  decorate();
  new MutationObserver(decorate).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
})();
