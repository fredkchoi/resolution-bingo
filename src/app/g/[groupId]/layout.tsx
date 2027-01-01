/** These pages hold no data of their own, so they can be served ready-made instead of waiting for a server to start. */
export const dynamic = "force-static";

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
