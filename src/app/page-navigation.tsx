"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/", label: "Dashboard" },
  { href: "/review", label: "Holdings" },
  { href: "/import", label: "Import" },
];

export function PageNavigation() {
  const pathname = usePathname();

  return (
    <nav aria-label="Main navigation" className="site-nav">
      {links.map((link) => {
        const current = pathname === link.href;
        return (
          <Link
            aria-current={current ? "page" : undefined}
            className={`nav-link${current ? " is-current" : ""}`}
            href={link.href}
            key={link.href}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
