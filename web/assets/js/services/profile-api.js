(() => {
  const account = document.querySelector('meta[name="ie104-profile-account"]');
  if (!account) return;
  const app = globalThis.IE104 ||= {};
  app.services ||= {};

  function completeDemoProfile(profile) {
    if (account.dataset.sampleIdentity !== 'true') return profile;
    const lecturer = account.dataset.role === 'lecturer';
    const actor = app.data?.currentLecturer || {};
    const defaults = lecturer ? {
      id: actor.id || 'GV001',
      email: actor.email || 'giangvien@example.com', phone: '0900000002',
      faculty: actor.faculty || 'Khoa Khoa học và Kỹ thuật Thông tin',
      department: actor.department || 'Thiết bị Di động và Công nghệ Web',
      degree: actor.degree || 'Thạc sĩ',
      expertise: actor.expertise || actor.research || 'Phát triển ứng dụng web, thiết kế phần mềm và cơ sở dữ liệu',
    } : app.data?.studentProfile || {};
    const state = { ...profile };
    const identity = lecturer ? ['id', 'faculty', 'department', 'degree'] : ['code', 'faculty', 'major', 'className', 'cohort'];
    for (const key of identity) {
      if (!String(state[key] ?? '').trim() && defaults[key]) state[key] = defaults[key];
    }
    // A saved empty contact field may be intentional: only fill a new demo profile.
    if (profile.revision === 0) {
      for (const key of lecturer ? ['email', 'phone', 'expertise'] : ['email', 'phone']) {
        if (!String(state[key] ?? '').trim() && defaults[key]) state[key] = defaults[key];
      }
    }
    return state;
  }

  async function request(profile) {
    const options = {
      cache: 'no-store', credentials: 'same-origin',
      headers: { 'X-IE104-Role': account.dataset.role, 'X-IE104-Account': account.content }
    };
    if (profile) {
      options.method = 'PATCH';
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(profile);
    }
    let response;
    try { response = await fetch('/api/profile', options); }
    catch { throw new Error('Không kết nối được máy chủ để đọc hoặc lưu hồ sơ.'); }
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.profile) throw new Error(result.error || 'Không thể xử lý hồ sơ. Vui lòng thử lại.');
    return completeDemoProfile(result.profile);
  }

  app.services.databaseProfile = {
    sampleIdentity: account.dataset.sampleIdentity === 'true',
    read: () => request(),
    save: (profile, revision) => request({ ...profile, revision })
  };
})();
