import { Skeleton } from "boneyard-js/react";
import type { ReactNode } from "react";

type CollectionSkeletonProps = {
  name: string;
  loading: boolean;
  fixture: ReactNode;
  children?: ReactNode;
  className?: string;
};

export function CollectionSkeleton({
  name,
  loading,
  fixture,
  children,
  className,
}: CollectionSkeletonProps) {
  return (
    <Skeleton
      name={name}
      loading={loading}
      fixture={fixture}
      transition
      animate="shimmer"
      className={className}
    >
      {children}
    </Skeleton>
  );
}
