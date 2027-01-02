import "./cloud.css";
import "./globals.css";
import "./workspace.css";
import "./stations.css";
import "./calendar.css";
import "./media.css";
import "./versions.css";
import "./assistant.css";
import "./accounts.css";
import "./comments.css";
import "./analytics.css";
import "./strategy.css";
import "./today.css";
import "./editorial.css";
import "./social-view.css";
export const metadata = {
  title: "Social Hub · ANRVS",
  description: "Editorial workspace for Ambedkar Nagar Railway Vikas Samiti",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
