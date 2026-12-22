import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Best tee time",
  description: "Find a Massachusetts public golf course with good weather.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        {/*
          Figtree, bundled locally as a flat CSS file with the glyphs
          inlined as data: URIs (see public/font.css, public/OFL.txt) —
          not a font file next/font can wrap, so a plain <link> is the
          only way to load it.
        */}
        {/* eslint-disable-next-line @next/next/no-css-tags */}
        <link rel="stylesheet" href="/font.css" />
      </head>
      <body>{children}</body>
    </html>
  );
}
