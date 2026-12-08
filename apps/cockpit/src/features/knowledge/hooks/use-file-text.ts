import { useQuery } from "@tanstack/react-query";

export function useFileText(fileId: string, open: boolean, load: () => Promise<string>) {
  return useQuery({
    queryKey: ["file-text", fileId],
    queryFn: load,
    enabled: open,
    gcTime: 0,
    retry: false,
  });
}
