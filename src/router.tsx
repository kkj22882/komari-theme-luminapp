import { createBrowserRouter, Navigate } from "react-router-dom";
import { lazy, Suspense, type ReactNode } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { RouteErrorFallback } from "@/components/shell/ErrorBoundary";
import { Spinner } from "@/components/ui/Spinner";
import { loadAssetsPage } from "@/services/assetsPageLoader";
import { Home } from "@/pages/Home";
import { ThemeManageRoute } from "@/pages/ThemeManageRoute";

const Instance = lazy(() =>
  import("@/pages/Instance").then((m) => ({ default: m.Instance })),
);
const Assets = lazy(() =>
  loadAssetsPage().then((m) => ({ default: m.Assets })),
);
const Compare = lazy(() =>
  import("@/pages/Compare").then((m) => ({ default: m.Compare })),
);
const Traffic = lazy(() =>
  import("@/pages/Traffic").then((m) => ({ default: m.Traffic })),
);
const Observatory = lazy(() =>
  import("@/pages/Observatory").then((m) => ({ default: m.Observatory })),
);
const NotFound = lazy(() =>
  import("@/pages/NotFound").then((m) => ({ default: m.NotFound })),
);

function LoadingFallback() {
  return (
    <div className="flex h-[60vh] items-center justify-center">
      <Spinner />
    </div>
  );
}

function suspended(page: ReactNode) {
  return <Suspense fallback={<LoadingFallback />}>{page}</Suspense>;
}

export const router = createBrowserRouter([
  {
    path: "/",
    element: <AppShell />,
    errorElement: <RouteErrorFallback />,
    children: [
      {
        index: true,
        element: <Home />,
      },
      {
        path: "instance/:uuid",
        element: suspended(<Instance />),
      },
      {
        path: "assets",
        element: suspended(<Assets />),
      },
      {
        path: "compare",
        element: suspended(<Compare />),
      },
      {
        path: "traffic",
        element: suspended(<Traffic />),
      },
      {
        path: "observatory",
        element: suspended(<Observatory />),
      },
      {
        path: "settings",
        element: <ThemeManageRoute />,
      },
      {
        path: "404",
        element: suspended(<NotFound />),
      },
      { path: "*", element: <Navigate to="/404" replace /> },
    ],
  },
]);
