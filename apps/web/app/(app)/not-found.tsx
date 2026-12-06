import Link from "next/link";

export default function NotFound() {
  return (
    <div className="ig-card sl-stack">
      <h1 className="ig-title">Kayıt bulunamadı</h1>
      <p className="sl-text">Aradığınız kayıt yok ya da görme yetkiniz yok.</p>
      <div><Link className="ig-btn" href="/">Ana sayfaya dön</Link></div>
    </div>
  );
}
