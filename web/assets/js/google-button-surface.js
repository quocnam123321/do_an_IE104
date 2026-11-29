// Keep the Google-provided control as the sole interactive element.
// The visible, non-interactive surface follows the login input's dimensions and type.
export function renderGoogleSignInButton(identity, host, options) {
  const { formButton, width, text, locale } = options;
  const icon = document.querySelector('#login-google svg');
  if (!formButton || !icon) {
    identity.renderButton(host, { type: 'standard', theme: 'outline', shape: 'rectangular', size: formButton ? 'medium' : 'large', text, logo_alignment: formButton ? 'center' : 'left', width: String(width), locale });
    return;
  }
  const input = document.querySelector('.login-form input:not([type="checkbox"]):not([type="radio"])');
  const inputStyle = getComputedStyle(input);
  const height = input.offsetHeight || 48;
  host.classList.add('database-google__button--input-parity');
  host.style.setProperty('--google-control-height', height + 'px');
  host.style.setProperty('--google-control-font-size', inputStyle.fontSize);
  host.style.setProperty('--google-control-radius', inputStyle.borderRadius);
  const presentation = document.createElement('span');
  presentation.className = 'database-google__presentation';
  presentation.setAttribute('aria-hidden', 'true');
  const label = document.createElement('span');
  label.textContent = document.getElementById('login-google').textContent.trim();
  presentation.append(icon.cloneNode(true), label);
  const native = document.createElement('div');
  native.className = 'database-google__native';
  native.style.width = width + 'px';
  native.style.transform = `scale(${host.clientWidth / width}, ${height / 32})`;
  host.replaceChildren(presentation, native);
  identity.renderButton(native, { type: 'standard', theme: 'outline', shape: 'rectangular', size: 'medium', text, logo_alignment: 'center', width: String(width), locale });
}
