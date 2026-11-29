import { authConfig, databaseAccount } from "./auth-api.js";

const endpoint = new URL("../../api/calendar/", import.meta.url);
const eventBatchSize = 5;
const requirementTopics = new Map([
  ["DA001", "thu-vien"],
  ["GV-DT001-N01", "thu-vien"],
  ["DA002", "ban-sach"],
  ["GV-SUP-DA002", "ban-sach"],
]);

const messages = {
  "calendar-file": "Mở website qua HTTP hoặc HTTPS để sử dụng Google Calendar.",
  "calendar-login-required": "Vui lòng đăng nhập tài khoản IE104 để tiếp tục.",
  "calendar-account-required": "Đăng nhập bằng tài khoản sinh viên có email để thêm lịch vào Google Calendar.",
  "calendar-access-denied": "Tài khoản của bạn chưa được cấp quyền đối với đề tài này.",
  "calendar-origin-denied": "Địa chỉ website này chưa được cấu hình cho Google Calendar.",
  "calendar-unconfigured": "Dịch vụ Google Calendar chưa được cấu hình cho dự án.",
  "calendar-invalid-edit": "Kiểm tra tên, nội dung và hạn nộp trước khi lưu.",
  "calendar-stale-edit": "Yêu cầu đã được sửa ở nơi khác. Tải lại trang để lấy bản mới nhất.",
  "calendar-unknown-event": "Không tìm thấy hạn nộp này trong danh mục đồng bộ Google Calendar.",
  "calendar-invalid-events": "Một số mốc có dữ liệu chưa hợp lệ. Kiểm tra tên và ngày giờ rồi thử lại.",
  "calendar-connect-required": "Cần kết nối lại tài khoản Google Calendar.",
};

export function calendarMessage(error) {
  return messages[error?.code] ?? "Không kết nối được dịch vụ lịch. Vui lòng thử lại.";
}

export async function calendarSession(role = "student") {
  if (location.protocol === "file:") return null;
  return await authConfig() ? databaseAccount(role) : null;
}

export async function calendarRequest(user, route, body = {}) {
  if (!user) {
    throw Object.assign(new Error("Calendar sign-in"), {
      code: location.protocol === "file:" ? "calendar-file" : "calendar-login-required",
    });
  }
  const response = await fetch(new URL(route, endpoint), {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-IE104-Role": user.role, "X-IE104-Account": user.id },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(185_000),
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error("Calendar request"), {
    code: data.code ?? (response.status === 401 ? "calendar-login-required"
      : response.status === 403 ? "calendar-access-denied" : "calendar-unavailable"),
  });
  return data;
}

export async function addCalendarEvents(user, selection) {
  const results = [];
  for (let offset = 0; offset < selection.length; offset += eventBatchSize) {
    const ids = [];
    const personalEvents = [];
    for (const event of selection.slice(offset, offset + eventBatchSize)) {
      if (typeof event === "string") ids.push(event);
      else personalEvents.push(event);
    }
    try {
      const response = await calendarRequest(user, "add", { ids, personalEvents });
      results.push(...response.results);
    } catch (error) {
      if (offset === 0 || error.code === "calendar-connect-required") throw error;
      results.push(...selection.slice(offset).map((event) => ({
        id: typeof event === "string" ? event : event.id, status: "failed",
      })));
      break;
    }
  }
  return { results };
}

function calendarRequirementId(projectId, requirementId) {
  const topic = requirementTopics.get(projectId);
  if (topic === "thu-vien" && /^requirement-(?:[1-9]|1\d|2[01])$/.test(requirementId)) return `${topic}--${requirementId}`;
  if (topic === "ban-sach" && /^requirement-[23]$/.test(requirementId)) return `${topic}--${requirementId}`;
  return null;
}

export async function loadCalendarRequirement(projectId, requirementId) {
  const id = calendarRequirementId(projectId, requirementId);
  if (!id) return null;
  try {
    const user = await calendarSession("lecturer");
    if (!user) return null;
    const { event } = await calendarRequest(user, "demo-requirement", { id });
    if (!event) return null;
    return {
      due: event.revision > 0 ? event.due : null,
      async save(deadline) {
        try {
          await calendarRequest(user, "demo-requirement", { id, revision: event.revision, due: deadline + "+07:00" });
        } catch (error) {
          throw new Error(calendarMessage(error));
        }
      },
    };
  } catch (error) {
    throw new Error(calendarMessage(error));
  }
}

// Every selected item needs exactly one recognized successful result.
export function calendarSyncComplete(selection, results) {
  if (!Array.isArray(results) || !selection.length || selection.length !== results.length) return false;
  const expected = new Set(selection.map(item => typeof item === 'string' ? item : item.id));
  const returned = new Set(results.map(item => item?.id));
  return expected.size === selection.length && returned.size === results.length &&
    results.every(item => expected.has(item?.id) && ['added', 'updated', 'existing'].includes(item.status));
}
