import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  BriefcaseBusiness,
  ChevronDown,
  FileText,
  LayoutDashboard,
  LogIn,
  LogOut,
  Map,
  Menu,
  ScanSearch,
  UserRound,
  X,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { apiRequest } from "@/lib/queryClient";

export function Navbar() {
  const [location] = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const toolsMenuRef = useRef<HTMLDetailsElement>(null);
  const { isAuthenticated, isLoading, user } = useAuth();
  const queryClient = useQueryClient();
  const logout = useMutation({
    mutationFn: () => apiRequest("POST", "/api/auth/logout"),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/auth/me"] });
      setMobileOpen(false);
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : "Unable to log out. Please try again.");
    },
  });

  useEffect(() => {
    setMobileOpen(false);
    toolsMenuRef.current?.removeAttribute("open");
  }, [location]);

  const navItem = (href: string, label: string, Icon: React.ElementType, mobile = false) => {
    const active = location === href || (href !== "/" && location.startsWith(href));
    return (
      <Link
        key={href}
        href={href}
        aria-current={active ? "page" : undefined}
        onClick={() => mobile && setMobileOpen(false)}
        className={`flex shrink-0 items-center gap-2 rounded-lg font-medium transition-colors ${
          mobile ? "w-full px-3 py-2.5 text-sm" : "px-2.5 py-2 text-xs"
        } ${
          active
            ? "bg-primary/10 text-primary"
            : "text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
        }`}
      >
        <Icon className={mobile ? "h-4 w-4" : "h-3.5 w-3.5"} />
        {label}
      </Link>
    );
  };

  const toolsActive = ["/builder", "/screener", "/learning-roadmap"].some((path) => location.startsWith(path));
  const accountControl = isLoading ? (
    <span className="px-2.5 py-2 text-xs text-muted-foreground">Checking session...</span>
  ) : isAuthenticated ? (
    <div className="flex items-center gap-2">
      <span className="hidden max-w-36 truncate text-xs text-muted-foreground xl:block">
        {user?.displayName || user?.email}
      </span>
      <button
        type="button"
        onClick={() => logout.mutate()}
        disabled={logout.isPending}
        className="flex shrink-0 items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground disabled:opacity-50"
      >
        <LogOut className="h-3.5 w-3.5" />
        {logout.isPending ? "Logging out..." : "Log out"}
      </button>
    </div>
  ) : navItem("/login", "Sign in", LogIn);

  return (
    <nav className="sticky top-0 z-50 border-b border-white/[0.08] bg-background/90 backdrop-blur-2xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-5 lg:px-8">
        <Link href="/" className="group flex shrink-0 items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-xl border border-primary/30 bg-primary/10 shadow-lg shadow-primary/10 transition-colors group-hover:border-primary/60">
            <img src="/images/resumehub-logo.svg" alt="" className="h-full w-full object-cover" />
          </span>
          <span>
            <span className="block font-semibold tracking-tight">Resume<span className="text-primary">Hub</span></span>
            <span className="hidden text-[9px] uppercase tracking-[0.18em] text-muted-foreground sm:block">Career intelligence</span>
          </span>
        </Link>

        <div className="hidden min-w-0 items-center gap-1 lg:flex">
          {navItem("/student", "Dashboard", LayoutDashboard)}
          {navItem("/resume", "My resume", UserRound)}
          {navItem("/jobs", "Jobs", BriefcaseBusiness)}
          <details ref={toolsMenuRef} className="group relative shrink-0">
            <summary
              aria-current={toolsActive ? "page" : undefined}
              className={`flex cursor-pointer list-none items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors [&::-webkit-details-marker]:hidden ${
                toolsActive
                  ? "bg-primary/10 text-primary"
                  : "text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
              }`}
            >
                <FileText className="h-3.5 w-3.5" />
                Tools
              <ChevronDown className="h-3.5 w-3.5 opacity-70 transition-transform group-open:rotate-180" />
            </summary>
            <div className="absolute right-0 top-full z-[60] mt-2 w-52 rounded-xl border border-white/10 bg-card p-1.5 shadow-2xl shadow-black/30">
              <Link href="/builder" className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground">
                <FileText className="h-4 w-4" />Resume builder
              </Link>
              <Link href="/screener" className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground">
                <ScanSearch className="h-4 w-4" />ATS screener
              </Link>
              <Link href="/learning-roadmap" className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground">
                <Map className="h-4 w-4" />Learning roadmap
              </Link>
            </div>
          </details>
          {accountControl}
        </div>

        <button
          type="button"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-muted-foreground transition hover:bg-white/[0.08] hover:text-foreground lg:hidden"
          aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
          aria-expanded={mobileOpen}
          aria-controls={mobileOpen ? "mobile-primary-navigation" : undefined}
          onClick={() => setMobileOpen((open) => !open)}
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div id="mobile-primary-navigation" className="border-t border-white/[0.08] bg-background/95 px-4 pb-4 pt-3 sm:px-5 lg:hidden">
          <div className="grid grid-cols-2 gap-1.5">
            {navItem("/student", "Dashboard", LayoutDashboard, true)}
            {navItem("/resume", "My resume", UserRound, true)}
            {navItem("/jobs", "Jobs", BriefcaseBusiness, true)}
            {navItem("/builder", "Resume builder", FileText, true)}
            {navItem("/screener", "ATS screener", ScanSearch, true)}
            {navItem("/learning-roadmap", "Roadmap", Map, true)}
          </div>
          <div className="mt-3 border-t border-white/[0.08] pt-3">
            {isAuthenticated && user && (
              <p className="mb-2 truncate px-3 text-xs text-muted-foreground">{user.displayName || user.email}</p>
            )}
            {isLoading ? (
              <p className="px-3 py-2 text-sm text-muted-foreground">Checking session...</p>
            ) : isAuthenticated ? (
              <button
                type="button"
                onClick={() => logout.mutate()}
                disabled={logout.isPending}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground hover:bg-white/[0.06] hover:text-foreground disabled:opacity-50"
              >
                <LogOut className="h-4 w-4" />
                {logout.isPending ? "Logging out..." : "Log out"}
              </button>
            ) : (
              navItem("/login", "Sign in", LogIn, true)
            )}
          </div>
        </div>
      )}
    </nav>
  );
}
