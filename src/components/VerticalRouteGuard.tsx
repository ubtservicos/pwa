import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import type { VerticalKey } from "@/config/verticalFlags";
import { useVerticalFlags } from "@/hooks/useVerticalFlags";

interface VerticalRouteGuardProps {
  vertical: VerticalKey;
  redirectTo: string;
  children: ReactNode;
}

export default function VerticalRouteGuard({
  vertical,
  redirectTo,
  children,
}: VerticalRouteGuardProps) {
  const { isVerticalActive } = useVerticalFlags();
  if (!isVerticalActive(vertical)) {
    return <Navigate to={redirectTo} replace />;
  }
  return <>{children}</>;
}
