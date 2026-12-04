import { Suspense } from "react";
import Script from "next/script";
import MobileMenu from "@/components/MobileMenu";
import SetsMenu from "@/components/SetsMenu";
import { listSets } from "@/lib/catalog";
import { newestSets } from "@/lib/sets";
import NavProgress from "@/components/NavProgress";
import HelperChat from "@/components/HelperChat";
import InstallApp from "@/components/InstallApp";
import IdeaBox, { SuggestIdea } from "@/components/IdeaBox";
import TourRunner from "@/components/TourRunner";
import PageViews from "@/components/PageViews";
import Link from "next/link";
import XFollow from "@/components/XFollow";
import { X_HANDLE } from "@/lib/social";
import { DM_Sans, Space_Grotesk } from "next/font/google";
import "./globals.css";
import { demoMode, getCurrentUser } from "@/lib/session";
import { logOut, setAdminView, setDemoTier } from "@/app/app/actions";
import UserMenu from "@/components/UserMenu";
import { avatarFor, initials } from "@/lib/avatar";

const body = DM_Sans({ subsets: ["latin"], variable: "--font-body", display: "swap" });
const head = Space_Grotesk({ subsets: ["latin"], variable: "--font-head", display: "swap" });

// Installed on a home screen (app/manifest.js): the dark theme around the app, and full screen on iPhone.
export const viewport = { themeColor: "#0b0e12", colorScheme: "dark" };

export const metadata = {
  metadataBase: new URL("https://tcgboogie.com"),
  appleWebApp: { capable: true, title: "TCG Boogie", statusBarStyle: "black-translucent" },
  title: { default: "TCG Boogie | Your next grail, at your kind of price", template: "%s | TCG Boogie" },
  description:
    "TCG Boogie watches eBay for graded and raw trading cards selling below their market value and alerts you before the auction ends.",
  openGraph: {
    title: "TCG Boogie",
    description: "Underpriced graded and raw card deals, found before the auction ends.",
    url: "https://tcgboogie.com",
    siteName: "TCG Boogie",
    type: "website",
  },
  twitter: { card: "summary_large_image", site: X_HANDLE, creator: X_HANDLE },
};

// Signed-in members: the logo opens their Home. Visitors: the homepage.
function Brand({ signedIn }) {
  return (
    <Link href={signedIn ? "/app/home" : "/"} className="brand" aria-label="TCG Boogie home">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="brand-card" src="/brand/card.webp" alt="" width={144} height={160} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="brand-word" src="/brand/wordmark.webp" alt="TCG Boogie" width={605} height={90} />
    </Link>
  );
}

export default async function RootLayout({ children }) {
  const user = await getCurrentUser();
  // Deals, Price alerts, Card scanner and Grade & Flip are on Home and the member tab bar, so the top bar stays short.
  // Sets opens a menu of the newest sets on hover (components/SetsMenu.js); the set list is cached for a week.
  const recentSets = user ? [] : await listSets().then((s) => newestSets(s).map((x) => ({ id: x.id, name: x.name, releaseDate: x.releaseDate, image: x.image }))).catch(() => []);
  const navLinks = [
    // Members: Home here, Collection and Sets in the left menu (Sets opens their progress). Visitors: Sets opens the
    // public set pages, no sign-in needed.
    ...(user ? [{ href: "/app/home", label: "Home" }] : [{ href: "/sets", label: "Sets", menu: "sets" }]),
    { href: "/sales", label: "Market Movers" },
    { href: "/#pricing", label: "Pricing" },
    { href: "/faq", label: "FAQ" },
  ];
  return (
    <html lang="en" className={`${body.variable} ${head.variable}`}>
      <head>
        {/* Before the page draws: keep collection values hidden if the member chose that (no flash of the total). */}
        <script dangerouslySetInnerHTML={{ __html: "try{if(localStorage.getItem('tcgb-hide-values')==='1')document.documentElement.classList.add('hide-values')}catch(e){}" }} />
      </head>
      <body>
        {/* X conversion tracking base code (pixel ri3dv): page views for X ads. Allowed in next.config.mjs's CSP.
            Not loaded when the browser sends Global Privacy Control (an opt-out of "sharing", privacy policy). */}
        <Script id="x-pixel" strategy="afterInteractive">{`if(!navigator.globalPrivacyControl){!function(e,t,n,s,u,a){e.twq||(s=e.twq=function(){s.exe?s.exe.apply(s,arguments):s.queue.push(arguments);
},s.version='1.1',s.queue=[],u=t.createElement(n),u.async=!0,u.src='https://static.ads-twitter.com/uwt.js',
a=t.getElementsByTagName(n)[0],a.parentNode.insertBefore(u,a))}(window,document,'script');
twq('config','ri3dv');}`}</Script>
        <Suspense fallback={null}><NavProgress /></Suspense>
        <Suspense fallback={null}><PageViews signedIn={Boolean(user)} /></Suspense>
        <HelperChat signedIn={Boolean(user)} />
        <IdeaBox />
        <InstallApp signedIn={Boolean(user)} />
        <Suspense fallback={null}><TourRunner signedIn={Boolean(user)} /></Suspense>
        {demoMode && (
          <div className="demo-bar">
            <div className="wrap">
              <b>Demo mode</b>
              <span className="muted">Sample data, nothing is saved permanently. Preview as:</span>
              <form action={setDemoTier.bind(null, "free")}>
                <button className={`btn sm ${user?.plan?.key === "free" ? "primary" : ""}`}>Free</button>
              </form>
              <form action={setDemoTier.bind(null, "premium")}>
                <button className={`btn sm ${user?.plan?.key === "premium" ? "primary" : ""}`}>Premium</button>
              </form>
              <form action={setDemoTier.bind(null, "ultra")}>
                <button className={`btn sm ${user?.plan?.key === "ultra" ? "primary" : ""}`}>Ultra</button>
              </form>
            </div>
          </div>
        )}
        {user?.isAdmin && !user.demo && (
          <div className="demo-bar">
            <div className="wrap">
              <b>Admin</b>
              <span className="muted">Preview the site as:</span>
              <form action={setAdminView.bind(null, "free")}>
                <button className={`btn sm ${user.plan.key === "free" ? "primary" : ""}`}>Free member</button>
              </form>
              <form action={setAdminView.bind(null, "premium")}>
                <button className={`btn sm ${user.plan.key === "premium" ? "primary" : ""}`}>Premium member</button>
              </form>
              <form action={setAdminView.bind(null, "ultra")}>
                <button className={`btn sm ${user.plan.key === "ultra" ? "primary" : ""}`}>Ultra member</button>
              </form>
            </div>
          </div>
        )}
        <header className="top">
          <div className="wrap">
            <Brand signedIn={Boolean(user)} />
            <nav className="main" aria-label="Main">
              {/* Signed-in members get Home first; signed-out visitors get Sets (the public set pages). How it works is in the footer. */}
              {navLinks.map((l) => (l.menu === "sets" ? <SetsMenu key={l.href} sets={recentSets} /> : <Link key={l.href} href={l.href}>{l.label}</Link>))}
            </nav>
            <div className="header-actions">
              {/* Phones: members also get Pulls here (the tab bar only has it inside the Premium menu). */}
              <MobileMenu links={user?.plan?.pulls ? [...navLinks.slice(0, 1), { href: "/app/pulls", label: "Pulls" }, ...navLinks.slice(1)] : navLinks} signedIn={Boolean(user)} />
              {user && (
                <SuggestIdea source="header" className="idea-btn" title="Suggest an idea"
                  label={<><span aria-hidden="true">💡</span><span className="idea-btn-text">Suggest an idea</span></>} />
              )}
              {user ? (
                <UserMenu name={user.name} email={user.email} avatarUrl={avatarFor(user).url} initials={initials(user)}
                  planLabel={user.plan.label} isAdmin={Boolean(user.isAdmin)} onLogOut={logOut} />
              ) : (
                <>
                  <Link href="/login" className="login-link">Log in</Link>
                  <Link href="/login?mode=signup" className="btn primary header-cta"><span className="cta-long">Get started free ↗</span><span className="cta-short">Start free</span></Link>
                </>
              )}
            </div>
          </div>
        </header>
        <main>{children}</main>
        <footer>
          <div className="wrap">
            <div>
              <Brand signedIn={Boolean(user)} />
              <p>
                © {new Date().getFullYear()} TCG Boogie. Not affiliated with eBay, TCGplayer, Nintendo, The Pokémon
                Company, or any game publisher. Prices, values and deals are automated estimates and can be wrong.
                Check every listing yourself before you buy; purchases are your own decision and at your own risk.
                See our <Link href="/terms#prices">Terms</Link>.
              </p>
            </div>
            <nav aria-label="Footer">
              <Link href="/how-it-works">How it works</Link>
              <Link href="/sales">Market Movers</Link>
              <Link href="/#pricing">Pricing</Link>
              <Link href="/faq">FAQ</Link>
              <Link href="/updates">What&apos;s new</Link>
              <Link href="/privacy">Privacy</Link>
              <Link href="/terms">Terms</Link>
              <SuggestIdea source="footer" label="Suggest an idea" className="link-btn footer-idea" />
              <XFollow className="footer-x"><span>{X_HANDLE}</span></XFollow>
            </nav>
          </div>
        </footer>
      </body>
    </html>
  );
}
