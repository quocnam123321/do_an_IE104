const notices = "/pages/chung/thong-bao";
export const notificationRedirects = Object.fromEntries(
  ["ke-hoach-hoc-vu", "bao-cao-nop-bai", "lich-bao-ve", "tong-ket-vinh-danh", "trang-2"].map(name => [
    `${notices}-${name}.html`,
    `${notices}.html?${name === "trang-2" ? "trang=2" : "loai=" + name}`,
  ]),
);
