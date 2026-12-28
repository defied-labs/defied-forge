/** Stands in for `next/navigation` (vitest.config.ts): what the hooks did with the router, in order. */
export const visited: string[] = [];

const router = {
  push: (href: string) => void visited.push(`push ${href}`),
  replace: (href: string) => void visited.push(`replace ${href}`),
  refresh: () => void visited.push("refresh"),
};

export const useRouter = () => router;
