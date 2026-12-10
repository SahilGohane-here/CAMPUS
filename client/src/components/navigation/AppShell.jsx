import React, { useEffect, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  Bell,
  BookOpen,
  Compass,
  GraduationCap,
  Home,
  LogOut,
  MessageSquare,
  Moon,
  Search,
  Sun,
  User,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { apiRequest } from '../../services/api.js';
import { Avatar } from '../common/Avatar.jsx';
import { TeacherBadge } from '../common/TeacherBadge.jsx';
import { formatRelativeTime } from '../../utils/formatters.js';

const NAV_ITEMS = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/classroom', label: 'Classroom', icon: GraduationCap },
  { to: '/chat', label: 'Chat', icon: MessageSquare },
  { to: '/feed', label: 'Feed', icon: Compass },
  { to: '/profile', label: 'Profile', icon: User },
];

export function AppShell({ children }) {
  const { user, noAuthMode, darkMode, toggleDarkMode, logout, socket } = useAuth();
  const navigate = useNavigate();

  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchResults, setSearchResults] = useState(null);
  const [searching, setSearching] = useState(false);

  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);

  const loadNotifications = async () => {
    try {
      const data = await apiRequest('/notifications');
      setNotifications(data.notifications || []);
      setUnreadCount(data.unreadCount || 0);
    } catch {}
  };

  useEffect(() => {
    loadNotifications();
  }, []);

  useEffect(() => {
    if (!socket) return;
    const onNotif = (notif) => {
      setNotifications((prev) => [notif, ...prev]);
      setUnreadCount((c) => c + 1);
    };
    socket.on('notification:new', onNotif);
    return () => socket.off('notification:new', onNotif);
  }, [socket]);

  const handleSearchSubmit = async (e) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearchOpen(true);
    setSearching(true);
    try {
      const data = await apiRequest(`/search?q=${encodeURIComponent(searchQuery.trim())}`);
      setSearchResults(data);
    } finally {
      setSearching(false);
    }
  };

  const handleMarkRead = async (id, link) => {
    await apiRequest(`/notifications/${id}/read`, { method: 'PATCH' }).catch(() => {});
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
    setUnreadCount((c) => Math.max(0, c - 1));
    setNotifOpen(false);
    if (link) navigate(link);
  };

  const handleMarkAllRead = async () => {
    await apiRequest('/notifications/read-all', { method: 'PATCH' }).catch(() => {});
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    setUnreadCount(0);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-page)] text-[var(--text-primary)] pb-16 md:pb-0">
      {/* 56px Top Navigation Bar */}
      <header className="sticky top-0 z-40 h-14 bg-[var(--bg-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.12)] px-3 sm:px-4 flex items-center justify-between gap-3">
        {/* Left: Logo + Global Search Pill */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1 md:flex-initial md:w-[300px]">
          <NavLink to="/" className="flex items-center gap-2 shrink-0">
            <div className="w-9 h-9 rounded-full bg-[#1877F2] text-white flex items-center justify-center font-bold text-[18px]">
              C
            </div>
            <span className="font-bold text-[18px] tracking-tight text-[#1877F2] hidden sm:inline">
              CAMPUS
            </span>
          </NavLink>

          <form onSubmit={handleSearchSubmit} className="flex-1 max-w-[240px]">
            <div className="flex items-center gap-2 rounded-full bg-[var(--bg-input)] px-3 py-1.5">
              <Search className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search CAMPUS..."
                className="w-full bg-transparent text-[14px] focus:outline-none"
              />
            </div>
          </form>
        </div>

        {/* Center: Exactly 5 Primary Navigation Tabs on Desktop */}
        <nav aria-label="Main navigation" className="hidden md:flex items-center h-full gap-1">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              title={label}
              className={({ isActive }) =>
                `relative h-full px-6 flex items-center justify-center transition-colors ${
                  isActive
                    ? 'text-[#1877F2]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-input)] rounded-lg my-1'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon className="w-6 h-6" />
                  <span className="sr-only">{label}</span>
                  {isActive && (
                    <span className="absolute bottom-0 left-0 right-0 h-[3px] bg-[#1877F2] rounded-t" />
                  )}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        {/* Right: Notifications, Theme Toggle, Profile Menu */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleDarkMode}
            className="w-9 h-9 rounded-full bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] flex items-center justify-center touch-target"
            aria-label="Toggle dark mode"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setNotifOpen((o) => !o);
                setMenuOpen(false);
              }}
              className="relative w-9 h-9 rounded-full bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] flex items-center justify-center touch-target"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] rounded-full bg-[#FA383E] text-white text-[11px] font-bold flex items-center justify-center px-1">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 mt-2 w-80 max-h-[70vh] overflow-y-auto campus-card border campus-divider z-50">
                <div className="flex items-center justify-between px-4 py-2.5 border-b campus-divider">
                  <span className="font-bold text-[15px]">Notifications</span>
                  {unreadCount > 0 && (
                    <button
                      onClick={handleMarkAllRead}
                      className="text-[12px] text-[#1877F2] font-semibold hover:underline"
                    >
                      Mark all read
                    </button>
                  )}
                </div>
                {notifications.length === 0 ? (
                  <p className="p-4 text-[13px] text-[var(--text-secondary)] text-center">
                    No notifications yet.
                  </p>
                ) : (
                  <div className="divide-y campus-divider">
                    {notifications.map((n) => (
                      <button
                        key={n.id}
                        onClick={() => handleMarkRead(n.id, n.link)}
                        className={`w-full text-left px-4 py-2.5 hover:bg-[var(--bg-input)] flex items-start gap-2.5 ${
                          !n.is_read ? 'bg-[#E7F3FF]/50 dark:bg-[#263951]/40' : ''
                        }`}
                      >
                        <Avatar name={n.actor_name || 'C'} srcKey={n.actor_avatar_key} size={34} />
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-medium leading-snug">{n.title}</p>
                          {n.body && (
                            <p className="text-[12px] text-[var(--text-secondary)] truncate">{n.body}</p>
                          )}
                          <p className="text-[11px] text-[#1877F2] mt-0.5">
                            {formatRelativeTime(n.created_at)}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setMenuOpen((o) => !o);
                setNotifOpen(false);
              }}
              className="flex items-center gap-1.5 rounded-full hover:bg-[var(--bg-input)] p-0.5 pr-2"
              aria-label="Account menu"
            >
              <Avatar name={user?.fullName} srcKey={user?.avatarKey} size={34} />
            </button>
            {menuOpen && (
              <div className="absolute right-0 mt-2 w-60 campus-card border campus-divider py-2 z-50">
                <div className="px-4 py-2 border-b campus-divider">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-[14px] truncate">{user?.fullName}</span>
                    <TeacherBadge isTeacher={user?.isTeacher} compact />
                  </div>
                  <p className="text-[12px] text-[var(--text-secondary)] truncate">@{user?.username}</p>
                </div>
                <button
                  onClick={() => {
                    setMenuOpen(false);
                    navigate('/profile');
                  }}
                  className="w-full px-4 py-2 text-left text-[14px] hover:bg-[var(--bg-input)] flex items-center gap-2"
                >
                  <User className="w-4 h-4" /> My Profile & AI Settings
                </button>
                {!noAuthMode ? (
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      logout();
                    }}
                    className="w-full px-4 py-2 text-left text-[14px] hover:bg-[var(--bg-input)] text-[#FA383E] flex items-center gap-2"
                  >
                    <LogOut className="w-4 h-4" /> Log out
                  </button>
                ) : (
                  <div className="px-4 py-2 text-[12px] text-[var(--text-secondary)]">
                    Non-Auth Mode Active
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 w-full">{children}</main>

      {/* Mobile Fixed Bottom Navigation — Exactly Five Primary Sections */}
      <nav
        aria-label="Mobile bottom navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 h-14 bg-[var(--bg-surface)] border-t campus-divider grid grid-cols-5"
      >
        {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold touch-target ${
                isActive ? 'text-[#1877F2]' : 'text-[var(--text-secondary)]'
              }`
            }
          >
            <Icon className="w-5 h-5" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      {/* Global Search Modal */}
      {searchOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-start justify-center p-4 pt-16">
          <div className="campus-card w-full max-w-2xl max-h-[80vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b campus-divider">
              <span className="font-bold text-[16px]">Search Results for "{searchQuery}"</span>
              <button
                onClick={() => setSearchOpen(false)}
                className="p-1.5 rounded-full hover:bg-[var(--bg-input)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-5">
              {searching && <p className="text-[var(--text-secondary)]">Searching CAMPUS...</p>}
              {!searching && searchResults && (
                <>
                  {searchResults.users?.length > 0 && (
                    <div>
                      <h4 className="text-[13px] font-bold uppercase text-[var(--text-secondary)] mb-2 flex items-center gap-1.5">
                        <Users className="w-4 h-4" /> Students & Teachers
                      </h4>
                      <div className="space-y-1.5">
                        {searchResults.users.map((u) => (
                          <button
                            key={u.id}
                            onClick={() => {
                              setSearchOpen(false);
                              navigate(`/profile/${u.username}`);
                            }}
                            className="w-full flex items-center gap-2.5 p-2 rounded-lg hover:bg-[var(--bg-input)] text-left"
                          >
                            <Avatar name={u.full_name} srcKey={u.avatar_key} size={36} />
                            <div>
                              <div className="flex items-center gap-1.5 font-semibold text-[14px]">
                                {u.full_name}
                                <TeacherBadge isTeacher={u.is_teacher} />
                              </div>
                              <p className="text-[12px] text-[var(--text-secondary)]">
                                @{u.username} {u.college ? `• ${u.college}` : ''}
                              </p>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {searchResults.posts?.length > 0 && (
                    <div>
                      <h4 className="text-[13px] font-bold uppercase text-[var(--text-secondary)] mb-2 flex items-center gap-1.5">
                        <BookOpen className="w-4 h-4" /> Educational Posts & Notes
                      </h4>
                      <div className="space-y-1.5">
                        {searchResults.posts.map((p) => (
                          <button
                            key={p.id}
                            onClick={() => {
                              setSearchOpen(false);
                              navigate(`/feed?q=${encodeURIComponent(p.title)}`);
                            }}
                            className="w-full p-2.5 rounded-lg hover:bg-[var(--bg-input)] text-left"
                          >
                            <p className="font-semibold text-[14px]">{p.title}</p>
                            <p className="text-[12px] text-[var(--text-secondary)]">
                              {p.subject || p.post_type} • by {p.author_name}
                            </p>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {searchResults.classrooms?.length > 0 && (
                    <div>
                      <h4 className="text-[13px] font-bold uppercase text-[var(--text-secondary)] mb-2">
                        Classrooms
                      </h4>
                      <div className="space-y-1.5">
                        {searchResults.classrooms.map((c) => (
                          <button
                            key={c.id}
                            onClick={() => {
                              setSearchOpen(false);
                              navigate(`/classroom?id=${c.id}`);
                            }}
                            className="w-full p-2 rounded-lg hover:bg-[var(--bg-input)] text-left"
                          >
                            <p className="font-semibold text-[14px]">{c.name}</p>
                            <p className="text-[12px] text-[var(--text-secondary)]">{c.subject}</p>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {searchResults.communities?.length > 0 && (
                    <div>
                      <h4 className="text-[13px] font-bold uppercase text-[var(--text-secondary)] mb-2">
                        Communities
                      </h4>
                      <div className="space-y-1.5">
                        {searchResults.communities.map((com) => (
                          <button
                            key={com.id}
                            onClick={() => {
                              setSearchOpen(false);
                              navigate(`/classroom?community=${com.id}`);
                            }}
                            className="w-full p-2 rounded-lg hover:bg-[var(--bg-input)] text-left"
                          >
                            <p className="font-semibold text-[14px]">{com.name}</p>
                            <p className="text-[12px] text-[var(--text-secondary)]">{com.category}</p>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {!searchResults.users?.length &&
                    !searchResults.posts?.length &&
                    !searchResults.classrooms?.length &&
                    !searchResults.communities?.length && (
                      <p className="text-center text-[var(--text-secondary)] py-6">
                        No matching educational resources found.
                      </p>
                    )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
