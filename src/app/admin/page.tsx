'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { toast } from 'sonner';
import {
  Loader2,
  PieChart,
  Monitor,
  Package,
  Mail,
  Terminal,
  Settings,
  FileText,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
} from 'lucide-react';
import { cn } from '@/lib/utils';

import GapService from '@/app/actions/GapServices';
import { useAppStore } from '@/store/useAppStore';
import { usePermission } from '@/hooks/usePermission';
import { Permission, isStaffRole } from '@/lib/permissions';

import Consignment from './components/Consignment';
import ManageScreen from './components/ManageScreen';
import SettingScreen from './components/SettingScreen';
import SaleScreen from './components/SaleScreen';
import SummaryScreen from './components/SummaryScreen';
import NoteScreen from './components/NoteScreen';

import './style.scss';

// ── Types ──
interface MenuItemType {
  key: number;
  icon: React.ReactNode;
  label: string;
  /** Mã ngắn dùng trên URL: /admin?tab=<slug> */
  slug: string;
  /** Có href → mở route riêng thay vì đổi màn hình trong trang này */
  href?: string;
  /** Quyền cần có để thấy mục này (không đặt = mọi nhân sự đều thấy) */
  permission?: Permission;
}

const menuItems: MenuItemType[] = [
  {
    key: 1,
    slug: 'thong-ke',
    icon: <PieChart className="h-5 w-5" />,
    label: 'Thống Kê',
    permission: 'VIEW_STATS',
  },
  {
    key: 2,
    slug: 'ghi-chu',
    icon: <Monitor className="h-5 w-5" />,
    label: 'Ghi Chú',
  },
  {
    key: 3,
    slug: 'quan-ly',
    icon: <Package className="h-5 w-5" />,
    label: 'Quản lý',
  },
  {
    key: 4,
    slug: 'ky-gui',
    icon: <Mail className="h-5 w-5" />,
    label: 'Ký gửi',
  },
  {
    key: 5,
    slug: 'ban-hang',
    icon: <Terminal className="h-5 w-5" />,
    label: 'Bán hàng',
  },
  {
    key: 6,
    slug: 'cai-dat',
    icon: <Settings className="h-5 w-5" />,
    label: 'Cài đặt',
    permission: 'VIEW_SETTINGS',
  },
  {
    key: 7,
    slug: 'bao-cao',
    icon: <FileText className="h-5 w-5" />,
    label: 'Báo cáo',
    href: '/admin/bao-cao',
    permission: 'VIEW_REPORT',
  },
];

/** Tab mặc định khi URL không có ?tab= hợp lệ (Ký gửi) */
const DEFAULT_PAGE = 4;
/** Các tab giữ nguyên khi chuyển đi (không bị hủy) để không mất form đang nhập dở */
const KEEP_ALIVE_PAGES = [4, 5];
const SIDEBAR_STORAGE_KEY = 'gap-admin-sidebar-collapsed';

/** Mã lỗi Parse: session token không hợp lệ / đã bị thu hồi */
const INVALID_SESSION_CODE = 209;
/** Mã lỗi Parse: không đủ quyền (server từ chối đăng nhập tài khoản bị khoá) */
const OPERATION_FORBIDDEN_CODE = 119;

// ── Component ──
const DashBoard: React.FC = () => {
  const router = useRouter();
  const {
    login,
    logout,
    userData,
    isAuthenticated,
    setUserData,
    setCategoryRedux,
    setUnitAddressRedux,
    setEventsRedux,
    fetchSettings,
  } = useAppStore();
  const { role, can, isStaff } = usePermission();

  const [isLogin, setIsLogin] = useState<boolean>(false);
  const [isLoadingLogin, setIsLoadingLogin] = useState<boolean>(false);
  const [numberPage, setNumberPage] = useState<number>(DEFAULT_PAGE);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [siderReady, setSiderReady] = useState<boolean>(false);
  const [showLoginDialog, setShowLoginDialog] = useState<boolean>(false);
  const [loginForm, setLoginForm] = useState({ username: '', password: '' });
  const [loginError, setLoginError] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  // Đã nạp xong dữ liệu đăng nhập lưu trong localStorage chưa (tránh nháy hộp đăng nhập khi F5)
  const [hydrated, setHydrated] = useState<boolean>(false);
  // Các tab giữ-sống đã từng mở; epoch tăng khi vào Cài đặt để các tab đó nạp lại dữ liệu mới
  const [visitedKeepAlive, setVisitedKeepAlive] = useState<number[]>([]);
  const [epoch, setEpoch] = useState<number>(0);

  // ── Chờ store nạp xong từ localStorage ──
  useEffect(() => {
    if (useAppStore.persist.hasHydrated()) {
      setHydrated(true);
      return;
    }
    return useAppStore.persist.onFinishHydration(() => setHydrated(true));
  }, []);

  // ── Sidebar: nhớ trạng thái thu gọn ──
  useEffect(() => {
    try {
      setSidebarCollapsed(localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1');
    } catch {
      /* localStorage không khả dụng */
    }
    // Bật hiệu ứng co giãn sau khi trạng thái đã áp dụng xong
    const id = requestAnimationFrame(() => setSiderReady(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const toggleSidebar = () => {
    setSidebarCollapsed(prev => {
      const next = !prev;
      document.documentElement.dataset.siderCollapsed = next ? '1' : '0';
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
      } catch {
        /* bỏ qua */
      }
      return next;
    });
  };

  // ── Tab hiện tại nằm trên URL (?tab=...) để F5 / nút Back / chia sẻ link đều đúng ──
  useEffect(() => {
    const readTab = () => {
      const slug = new URLSearchParams(window.location.search).get('tab');
      const found = menuItems.find(item => item.slug === slug && !item.href);
      setNumberPage(found ? found.key : DEFAULT_PAGE);
    };
    readTab();
    window.addEventListener('popstate', readTab);
    return () => window.removeEventListener('popstate', readTab);
  }, []);

  // ── Check signed ──
  const checkIsSigned = useCallback(() => {
    if (!hydrated) return;
    if (userData?.sessionToken || isAuthenticated) {
      setIsLogin(true);
      setIsLoadingLogin(false);
      setShowLoginDialog(false);
    } else if (!isLogin) {
      setShowLoginDialog(true);
    }
  }, [hydrated, userData, isAuthenticated, isLogin]);

  useEffect(() => {
    checkIsSigned();
  }, [checkIsSigned]);

  // ── Làm mới vai trò từ server + đăng xuất nếu phiên đã bị thu hồi ──
  // Vai trò lưu trong localStorage từ lúc đăng nhập; không làm mới thì tài khoản
  // vừa bị khoá hoặc đổi vai trò vẫn dùng được giao diện cũ.
  useEffect(() => {
    if (!isLogin || !userData?.sessionToken) return;
    let cancelled = false;
    const refreshMe = async () => {
      const me = await GapService.getCurrentUser();
      if (cancelled || !me) return;
      if (me.code === INVALID_SESSION_CODE) {
        logout();
        setIsLogin(false);
        setShowLoginDialog(true);
        toast.error('Phiên đăng nhập đã hết hạn hoặc tài khoản đã bị khoá');
        return;
      }
      if (me.objectId && me.role !== userData.role) {
        setUserData({
          ...userData,
          ...me,
          sessionToken: userData.sessionToken,
        });
      }
    };
    refreshMe();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLogin]);

  // ── Fetch initial data ──
  useEffect(() => {
    if (!isLogin) return;
    const fetchInitialData = async () => {
      try {
        // Chạy song song thay vì chờ lần lượt — một lỗi không chặn các lệnh còn lại
        const [, categoryRes, unitAddressRes, eventsRes] =
          await Promise.allSettled([
            fetchSettings(),
            GapService.getCategory(),
            GapService.getUnitAddress(),
            GapService.getEvents(),
          ]).then(results =>
            results.map(r => (r.status === 'fulfilled' ? r.value : null))
          );
        if (categoryRes?.results) setCategoryRedux(categoryRes.results);
        if (unitAddressRes?.result) setUnitAddressRedux(unitAddressRes.result);
        if (eventsRes?.results) setEventsRedux(eventsRes.results);
      } catch (err) {
        console.error('Error fetching initial data:', err);
      }
    };
    fetchInitialData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLogin]);

  // ── Login ──
  const onFinish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginForm.username || !loginForm.password) {
      setLoginError('Vui lòng nhập tên tài khoản và mật khẩu');
      return;
    }
    setLoginError('');
    setIsLoadingLogin(true);
    try {
      const result = await GapService.logInAdmin(
        loginForm.username,
        loginForm.password
      );
      if (result?.sessionToken && !isStaffRole(result.role)) {
        // Tài khoản khách hàng (hoặc vai trò lạ) không được vào trang quản trị
        setLoginError('Tài khoản này không có quyền vào trang quản trị');
        setIsLoadingLogin(false);
      } else if (result?.sessionToken) {
        GapService.updateIPHASH({ userData: result });
        login(result, result.sessionToken);
        toast.success('Đăng nhập thành công');
        setIsLogin(true);
        setIsLoadingLogin(false);
        setShowLoginDialog(false);
        setLoginForm({ username: '', password: '' });
        setLoginError('');
      } else {
        setLoginError(
          result?.code === OPERATION_FORBIDDEN_CODE && result?.error
            ? result.error
            : 'Sai tài khoản hoặc mật khẩu'
        );
        setIsLoadingLogin(false);
      }
    } catch (err) {
      console.error(err);
      setLoginError('Đăng nhập thất bại, vui lòng thử lại');
      setIsLoadingLogin(false);
    }
  };

  const handleSignOut = () => {
    logout();
    setIsLogin(false);
    setShowLoginDialog(true);
    toast.success('Đã đăng xuất');
  };

  const handleChoosePage = (item: MenuItemType) => {
    if (item.href) {
      router.push(item.href);
      return;
    }
    if (item.key === numberPage) return;
    setNumberPage(item.key);
    window.history.pushState(null, '', `/admin?tab=${item.slug}`);
  };

  const visibleMenuItems = menuItems.filter(
    item => !item.permission || can(item.permission)
  );

  // ── Phím tắt Alt+1..9 để chuyển mục menu ──
  const shortcutRef = useRef<(e: KeyboardEvent) => void>(() => {});
  shortcutRef.current = (e: KeyboardEvent) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (!isLogin || showLoginDialog) return;
    const match = /^Digit([1-9])$/.exec(e.code);
    if (!match) return;
    const item = visibleMenuItems[Number(match[1]) - 1];
    if (!item) return;
    e.preventDefault();
    handleChoosePage(item);
  };
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => shortcutRef.current(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Tab thực sự được hiển thị (lớp phòng thủ: không đủ quyền thì về tab mặc định)
  const requiredPermission = menuItems.find(
    item => item.key === numberPage
  )?.permission;
  const activePage =
    requiredPermission && !can(requiredPermission) ? DEFAULT_PAGE : numberPage;

  // Ghi nhớ tab giữ-sống đã mở; vào Cài đặt thì đánh dấu để nạp lại dữ liệu khi quay về
  useEffect(() => {
    if (KEEP_ALIVE_PAGES.includes(activePage)) {
      setVisitedKeepAlive(prev =>
        prev.includes(activePage) ? prev : [...prev, activePage]
      );
    }
    if (activePage === 6) setEpoch(prev => prev + 1);
  }, [activePage]);

  const renderScreen = (page: number) => {
    switch (page) {
      case 1:
        return <SummaryScreen />;
      case 2:
        return <NoteScreen />;
      case 3:
        return <ManageScreen />;
      case 4:
        return <Consignment />;
      case 5:
        return <SaleScreen />;
      case 6:
        return <SettingScreen />;
      default:
        return <Consignment />;
    }
  };

  const renderContent = () => (
    <>
      {/* Tab giữ-sống: ẩn đi thay vì hủy → không mất form đang nhập */}
      {KEEP_ALIVE_PAGES.map(page =>
        visitedKeepAlive.includes(page) || activePage === page ? (
          <div
            key={`${page}-${epoch}`}
            className={cn(activePage !== page && 'hidden')}
            hidden={activePage !== page}
          >
            {renderScreen(page)}
          </div>
        ) : null
      )}
      {/* Các tab còn lại: nạp mới mỗi lần vào để dữ liệu luôn mới */}
      {!KEEP_ALIVE_PAGES.includes(activePage) && (
        <div key={activePage} className="tab-fade">
          {renderScreen(activePage)}
        </div>
      )}
    </>
  );

  // Đã đăng nhập nhưng vai trò không hợp lệ (bị khoá, là khách hàng, chưa được cấp)
  if (isLogin && !isStaff) {
    return (
      <div className="dashboard-container">
        <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
          <p className="text-lg font-semibold">
            Tài khoản chưa được cấp quyền hoặc đã bị khoá
          </p>
          <p className="text-sm text-muted-foreground">
            Vai trò hiện tại: {role || '(trống)'}. Liên hệ IT để được cấp quyền.
          </p>
          <Button onClick={handleSignOut}>Đăng xuất</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="dashboard-container">
      {/* Đặt trạng thái sidebar trước lần vẽ đầu tiên để F5 không bị nháy rộng → hẹp */}
      <script
        dangerouslySetInnerHTML={{
          __html: `try{document.documentElement.dataset.siderCollapsed=localStorage.getItem('${SIDEBAR_STORAGE_KEY}')==='1'?'1':'0'}catch(e){}`,
        }}
      />
      {/* ── Login Dialog ── */}
      <Dialog open={showLoginDialog} onOpenChange={() => {}}>
        <DialogContent
          className="max-w-sm"
          onPointerDownOutside={e => e.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle className="text-center">Đăng nhập</DialogTitle>
          </DialogHeader>
          <form onSubmit={onFinish} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="username">Tài khoản</Label>
              <Input
                id="username"
                autoFocus
                autoComplete="username"
                value={loginForm.username}
                onChange={e => {
                  setLoginError('');
                  setLoginForm(prev => ({ ...prev, username: e.target.value }));
                }}
                placeholder="Nhập tên tài khoản..."
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Mật khẩu</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  className="pr-10"
                  value={loginForm.password}
                  onChange={e => {
                    setLoginError('');
                    setLoginForm(prev => ({
                      ...prev,
                      password: e.target.value,
                    }));
                  }}
                  placeholder="Nhập mật khẩu..."
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(prev => !prev)}
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
            {loginError && (
              <p role="alert" className="text-sm text-red-600">
                {loginError}
              </p>
            )}
            <Button type="submit" className="w-full" disabled={isLoadingLogin}>
              {isLoadingLogin ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Đang đăng
                  nhập...
                </>
              ) : (
                'OK'
              )}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── Dashboard ── */}
      <div className="dashboard-container-wrapper">
        {/* ── Sidebar ── */}
        <div
          className={cn(
            'sider-container',
            siderReady && 'sider-ready',
            sidebarCollapsed && 'sider-collapsed'
          )}
        >
          {/* Logo */}
          <div className="sidebar-logo">
            <div className="sidebar-logo-icon">
              <Image
                src="/images/Icon/ALogoWhite.svg"
                alt="GA"
                width={32}
                height={32}
              />
            </div>
            {!sidebarCollapsed && (
              <span className="sidebar-logo-text">
                <Image
                  src="/images/Icon/giveawayTextWhite.svg"
                  alt="GiveAway"
                  width={70}
                  height={15}
                  style={{ width: 'auto', height: 'auto' }}
                />
              </span>
            )}
          </div>

          <div className="sidebar-divider" />

          {/* Nav */}
          <nav className="sidebar-nav">
            {visibleMenuItems.map((item, index) => {
              const isActive = activePage === item.key;
              const shortcut = index < 9 ? ` (Alt+${index + 1})` : '';
              return (
                <button
                  key={item.key}
                  title={`${item.label}${shortcut}`}
                  aria-label={item.label}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => handleChoosePage(item)}
                  className={cn(
                    'sidebar-nav-btn',
                    isActive && 'sidebar-nav-btn--active'
                  )}
                >
                  <span className="sidebar-nav-icon">{item.icon}</span>
                  <span className="sidebar-label">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Bottom */}
          <div className="sidebar-bottom">
            <div className="sidebar-divider" />
            <button
              title="Đăng xuất"
              aria-label="Đăng xuất"
              onClick={handleSignOut}
              className="sidebar-nav-btn sidebar-nav-btn--logout"
            >
              <span className="sidebar-nav-icon">
                <LogOut className="h-5 w-5" />
              </span>
              <span className="sidebar-label">Đăng xuất</span>
            </button>
          </div>

          {/* Toggle tab — gắn vào mép phải sidebar */}
          <button
            title={sidebarCollapsed ? 'Mở rộng sidebar' : 'Thu gọn sidebar'}
            aria-label={
              sidebarCollapsed ? 'Mở rộng sidebar' : 'Thu gọn sidebar'
            }
            aria-expanded={!sidebarCollapsed}
            onClick={toggleSidebar}
            className="sidebar-toggle-tab"
          >
            {sidebarCollapsed ? (
              <ChevronRight className="h-3.5 w-3.5" />
            ) : (
              <ChevronLeft className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {/* ── Content ── */}
        <div className="dashboard-content">{renderContent()}</div>
      </div>
    </div>
  );
};

export default DashBoard;
