import { createSlice } from '@reduxjs/toolkit';

const uiSlice = createSlice({
  name: 'ui',
  initialState: {
    sidebarOpen: true,
    sidebarCollapsed: false,
    globalSearchOpen: false,
    notifications: [],
    unreadCount: 0,
  },
  reducers: {
    toggleSidebar: (state) => {
      state.sidebarOpen = !state.sidebarOpen;
    },
    setSidebarOpen: (state, action) => {
      state.sidebarOpen = action.payload;
    },
    toggleSidebarCollapsed: (state) => {
      state.sidebarCollapsed = !state.sidebarCollapsed;
    },
    setGlobalSearchOpen: (state, action) => {
      state.globalSearchOpen = action.payload;
    },
    setNotifications: (state, action) => {
      const payload = action.payload;
      const items = Array.isArray(payload) ? payload : (payload?.items || []);
      state.notifications = items;
      state.unreadCount = Array.isArray(payload)
        ? items.filter((n) => !n.is_read).length
        : (payload?.unreadCount ?? items.filter((n) => !n.is_read).length);
    },
    markNotificationRead: (state, action) => {
      const notification = state.notifications.find((n) => n.id === action.payload);
      if (notification && !notification.is_read) {
        notification.is_read = true;
        state.unreadCount = Math.max(0, state.unreadCount - 1);
      }
    },
    /** Takes back a "read" that the server did not accept. */
    restoreUnread: (state, action) => {
      const ids = new Set(action.payload.ids);
      state.notifications.forEach((n) => { if (ids.has(n.id)) n.is_read = false; });
      state.unreadCount += action.payload.count;
    },
    markAllNotificationsRead: (state) => {
      state.notifications.forEach((n) => { n.is_read = true; });
      state.unreadCount = 0;
    },
  },
});

export const {
  toggleSidebar,
  setSidebarOpen,
  toggleSidebarCollapsed,
  setGlobalSearchOpen,
  setNotifications,
  markNotificationRead,
  restoreUnread,
  markAllNotificationsRead,
} = uiSlice.actions;

export default uiSlice.reducer;
