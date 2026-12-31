import { PAGE } from "./navigation.js";

export const initialState = {
  page: PAGE.DASHBOARD,
  visit: 0, // bertambah tiap navigasi, termasuk ke halaman yang sama
  sidebarCollapsed: false,
  menuOpen: false,
  unread: 0,
  pendingLeave: null, // { to, message, discard }
};

// Keputusan navigasi sebagai fungsi murni: halaman dengan perubahan belum disimpan minta konfirmasi dulu.
export function navigationAction(currentPage, to, getLeaveGuard) {
  const guard = to === currentPage ? null : getLeaveGuard(currentPage);
  return guard ? { type: "askLeave", pending: { to, ...guard } } : { type: "navigate", to };
}

export function appReducer(state, action) {
  switch (action.type) {
    case "navigate":
      return { ...state, page: action.to, visit: state.visit + 1, menuOpen: false, pendingLeave: null };
    case "askLeave":
      return { ...state, menuOpen: false, pendingLeave: action.pending };
    case "cancelLeave":
      return state.pendingLeave ? { ...state, pendingLeave: null } : state;
    case "toggleSidebar":
      return { ...state, sidebarCollapsed: !state.sidebarCollapsed };
    case "toggleMenu":
      return { ...state, menuOpen: !state.menuOpen };
    case "closeMenu":
      return { ...state, menuOpen: false };
    case "setUnread":
      return state.unread === action.count ? state : { ...state, unread: action.count };
    default:
      return state;
  }
}
