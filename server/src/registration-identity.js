export function registrationIdentity(input, role) {
  const name = typeof input.fullName === "string" ? input.fullName.trim() : "";
  const code = typeof input.institutionCode === "string" ? input.institutionCode.trim().toUpperCase() : "";
  if (!name || name.length > 100 || /[\x00-\x1f\x7f]/.test(name)) return { error: "Nhập họ tên từ 1 đến 100 ký tự." };
  if (role === "student" ? !/^[0-9]{8}$/.test(code) : !/^[A-Z0-9._-]{1,32}$/.test(code)) {
    return { error: role === "student" ? "Nhập MSSV gồm 8 chữ số." : "Mã giảng viên cần 1–32 ký tự, gồm chữ, số, dấu chấm, gạch dưới hoặc gạch ngang." };
  }
  return { name, code };
}

export async function insertRegisteredAccount(client, { username, passwordHash, email, role, name, code }) {
  const result = await client.query(`
    INSERT INTO accounts (username, password_hash, email, role, status, display_name, institution_code)
    VALUES ($1, $2, $3, $4, 'active', $5, $6)
    ON CONFLICT (username) DO NOTHING
    RETURNING id, username, email, role, status, display_name, institution_code
  `, [username, passwordHash, email, role, name, code]);
  if (!result.rowCount) return null;
  await client.query(`
    INSERT INTO account_profiles (account_id, full_name, contact_email, phone, expertise)
    VALUES ($1, $2, $3, '', '')
  `, [result.rows[0].id, name, email || ""]);
  return result.rows[0];
}
