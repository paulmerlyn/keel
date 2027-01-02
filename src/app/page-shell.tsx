import type { ReactNode } from "react";
import Link from "next/link";
import Image from "next/image";
import { PageNavigation } from "./page-navigation";

export function PageShell({ children }: { children: ReactNode }) {
  return (
    <div className="site-shell">
      <header className="site-header">
        <div className="site-header-inner">
          <Link aria-label="Keel home" className="wordmark" href="/">
            <Image
              alt=""
              className="wordmark-mark"
              height={32}
              src="/favicon.ico"
              unoptimized
              width={32}
            />
            Keel
          </Link>
          <p className="site-descriptor">
            A rules-based portfolio steward with AI-assisted classification,
            evaluation, and recommendation features
          </p>
          <PageNavigation />
        </div>
      </header>
      <main className="page-main">{children}</main>
      <footer className="site-footer">
        Decision support, not financial advice. Keel never places trades.
      </footer>
    </div>
  );
}
