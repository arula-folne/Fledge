import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fledgeApi } from '../../api/fledgeApi'

/** Modrinth `/tag/loader` の SVG アイコン（name → icon HTML） */
export function useModrinthLoaderIcons() {
  const query = useQuery({
    queryKey: ['modrinth-loader-tags'],
    queryFn: () => fledgeApi.content.listLoaderTags(),
    staleTime: 1000 * 60 * 60 * 24,
  })

  return useMemo(() => {
    const map = new Map<string, string>()
    for (const tag of query.data ?? []) {
      if (tag.icon?.trim()) {
        map.set(tag.name.toLowerCase(), tag.icon)
      }
    }
    return map
  }, [query.data])
}
