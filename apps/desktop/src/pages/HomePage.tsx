import { useQuery } from '@tanstack/react-query'
import { fledgeApi } from '../api/fledgeApi'
import { NewsList } from '../features/news/NewsList'
import { HomeLibrarySection } from '../features/instances/HomeLibrarySection'

export default function HomePage() {
  const instancesQuery = useQuery({
    queryKey: ['instances'],
    queryFn: () => fledgeApi.instances.list(),
  })
  const settingsQuery = useQuery({
    queryKey: ['settings'],
    queryFn: () => fledgeApi.settings.get(),
  })

  const showNews = settingsQuery.data?.homeNewsVisible ?? true
  const instances = instancesQuery.data ?? []

  return (
    <div
      className={[
        'flex h-full min-h-0 flex-col gap-[var(--home-gap)] overflow-hidden',
        // お知らせ表示時のみ右カラムを取る。非表示時は一覧を全幅にし、カードサイズそのままで +1 列入るようにする
        showNews
          ? 'lg:grid lg:grid-cols-[minmax(0,1fr)_var(--home-news-col)] lg:grid-rows-[minmax(0,1fr)]'
          : '',
      ].join(' ')}
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden lg:h-full">
        <HomeLibrarySection instances={instances} />
      </div>

      {showNews ? (
        <div className="min-h-0 min-w-0 flex-1 overflow-hidden lg:h-full">
          <NewsList compact showMinimize />
        </div>
      ) : null}
    </div>
  )
}
