"use client";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { AppShell, Icons as I, type NavItem, type Notice } from "@/components/ingot/shell/kit";
import { logout } from "@/app/actions";
import { initials, since } from "@/lib/format";
import type { Counts, Me, NoticeRow } from "@/lib/types";

const has = (me: Me, ...roles: string[]) => roles.some((r) => me.user.roles.includes(r));

/** Uygulama kabuğu: Loopo kiti, Türkçe yollar. Gezinme öğeleri role göre görünür; yetkiyi yine API denetler. */
export function Shell({ me, counts, notices, children }: { me: Me; counts: Counts; notices: NoticeRow[]; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const page = pathname === "/" ? "home" : pathname.split("/")[1]!;
  const staff = me.user.teams.length > 0;
  const broad = has(me, "admin", "auditor", "portfolio");
  const nav: NavItem[] = [
    { id: "home", label: "Ana sayfa", icon: I.LayoutDashboard, group: "Genel" },
    { id: "portal", label: "Yeni talep", icon: I.Plus, group: "Genel" },
    { id: "talepler", label: "Talepler", icon: I.FileText, group: "Genel", badge: counts.mine || undefined },
    ...(staff || broad ? [{ id: "kuyruk", label: "İş kuyruğu", icon: I.Hammer, group: "İş", badge: counts.queue || undefined }] : []),
    { id: "onaylar", label: "Onaylar", icon: I.Shield, group: "İş", badge: counts.approvals || undefined },
    { id: "varliklar", label: "Varlıklar", icon: I.Server, group: "İş" },
    { id: "yukumlulukler", label: "Yükümlülükler", icon: I.Calendar, group: "İş" },
    ...(broad ? [{ id: "raporlar", label: "Raporlar", icon: I.Reports, group: "Yönetim" }] : []),
    ...(has(me, "admin", "auditor") ? [{ id: "denetim", label: "Denetim kaydı", icon: I.FileShield, group: "Yönetim" }] : []),
    ...(has(me, "admin") ? [{ id: "yonetim", label: "Yönetim paneli", icon: I.Puzzle, group: "Yönetim" }] : []),
  ];
  const go = (id: string) => router.push(id === "home" ? "/" : "/" + id);
  const notifications: Notice[] = notices.map((n) => ({ id: n.id, title: n.title, body: n.body, time: n.at ? since(n.at) + (new Date(n.at) > new Date() ? " sonra" : " önce") : "", tone: n.tone, href: n.href }));
  return (
    <AppShell
      brand="Sightline"
      layout="panel"
      nav={nav}
      footer={[{ id: "ayarlar", label: "Ayarlar", icon: I.Settings }]}
      settingsId="ayarlar"
      page={page}
      onNavigate={go}
      workspace={me.org}
      user={{ name: me.user.name, email: me.user.email, initials: initials(me.user.name) }}
      notifications={notifications}
      onOpenNotice={(n) => n.href && router.push(n.href)}
      onSignOut={() => void logout()}
      menu={me.demo ? [{ label: "Kişi değiştir (demo)", icon: I.Users, onClick: () => router.push("/login") }] : []}
      commands={[
        { id: "new", label: "Yeni talep aç", icon: I.Plus, run: () => router.push("/portal") },
        { id: "mine", label: "Taleplerim", icon: I.FileText, run: () => router.push("/talepler?view=mine") },
      ]}
    >
      {me.mfaEnrollmentRequired && (
        <div className="sl-warnbox" role="alert">Yönetici hesabı: yönetim işlemleri için <a className="sl-link" href="/ayarlar">iki adımlı doğrulamayı açın</a>.</div>
      )}
      {children}
    </AppShell>
  );
}
