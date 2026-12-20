import React from "react";

interface SkeletonProps {
  className?: string;
}

/**
 * Skeleton Loader GPU-friendly (opacity uniquement) pour respecter les 5 états d'interface.
 */
export const Skeleton: React.FC<SkeletonProps> = ({ className = "" }) => (
  <div
    aria-hidden="true"
    className={`animate-skeleton rounded-md bg-muted/70 ${className}`}
  />
);

export const ViewLoadingSkeleton: React.FC<{ label?: string }> = ({
  label = "Préparation de votre espace sécurisé...",
}) => (
  <div
    role="status"
    aria-live="polite"
    className="min-h-screen w-full bg-background text-foreground flex flex-col items-center justify-center p-6"
  >
    <div className="w-full max-w-2xl space-y-6 rounded-xl border border-border bg-card p-6 sm:p-8">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Skeleton className="h-9 w-9 rounded-lg" />
          <div className="space-y-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-28" />
          </div>
        </div>
        <Skeleton className="h-7 w-24 rounded-full" />
      </div>
      <div className="space-y-3 pt-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
        <Skeleton className="h-28 w-full rounded-lg" />
      </div>
      <div className="flex items-center justify-between pt-2">
        <p className="text-xs text-muted-foreground">{label}</p>
        <Skeleton className="h-9 w-36 rounded-lg" />
      </div>
    </div>
  </div>
);
