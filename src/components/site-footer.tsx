import Link from "next/link";
export function SiteFooter() {
  return (
    <footer className="footer">
      <div className="footer-inner wrap">
        <Link className="brand" href="/">场景图库</Link>
        <span className="footer-note">场景图模板库 · 已应用 1:1 + 9:16 配对规则</span>
      </div>
    </footer>
  );
}
