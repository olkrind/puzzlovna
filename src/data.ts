import generated from './generated/albums.json'

export interface ImageSize {
  src: string
  width: number
  height: number
}

export interface PhotoEntry {
  name: string
  width: number
  height: number
  srcSet: ImageSize[]
}

export interface Album {
  slug: string
  title: string
  date: string
  cover: string | null
  /** обложка из отдельного файла, которого нет среди фото альбома */
  coverPhoto?: PhotoEntry
  /** промежуток между фото в сетке, px; по умолчанию 2 */
  spacing?: number
  /** "strokes" — части-мазки по цвету вместо обычных */
  cut?: 'strokes'
  photos: PhotoEntry[]
}

// Фото отдаёт воркер проекта tcp: photos/<альбом>/<файл> → <PHOTOS_URL>/<альбом>/<файл>.
const PHOTOS_URL = 'https://tcp.olkrind.workers.dev'
const photoUrl = (src: string) => src.replace(/^photos\//, `${PHOTOS_URL}/`)
const withPhotoUrls = (p: PhotoEntry): PhotoEntry => ({
  ...p,
  srcSet: p.srcSet.map((s) => ({ ...s, src: photoUrl(s.src) })),
})

const photoAlbums: Album[] = (generated as Album[]).map((album) => ({
  ...album,
  coverPhoto: album.coverPhoto && withPhotoUrls(album.coverPhoto),
  photos: album.photos.map(withPhotoUrls),
}))

// Прототип частей-мазков. Задан здесь, а не в albums.json: npm run albums перезаписывает этот файл.
const strokesPhotos: PhotoEntry[] = [
  {
    name: 'eye.webp',
    width: 1600,
    height: 1600,
    srcSet: [
      { src: `${import.meta.env.BASE_URL}strokes/eye-640.webp`, width: 640, height: 640 },
      { src: `${import.meta.env.BASE_URL}strokes/eye-1600.webp`, width: 1600, height: 1600 },
    ],
  },
  ...(photoAlbums
    .find((album) => album.slug === 'zarevna-exhibition-24')
    ?.photos.filter((photo) => photo.name === 'DSCF3527_resized.jpg') ?? []),
]

export const albums: Album[] = [
  { slug: 'strokes', title: 'Мазки', date: '2026-11-07', cover: strokesPhotos[0].name, cut: 'strokes', photos: strokesPhotos },
  ...photoAlbums,
]

export const coverOf = (album: Album) =>
  album.coverPhoto ?? album.photos.find((p) => p.name === album.cover) ?? album.photos[0]

// ДД.ММ.ГГГГ независимо от языка браузера.
export const formatDate = (iso: string) => iso.split('-').reverse().join('.')

// Ближайший размер не меньше нужной ширины.
export const pickSize = (photo: PhotoEntry, minWidth: number) =>
  photo.srcSet.find((s) => s.width >= minWidth) ?? photo.srcSet[photo.srcSet.length - 1]
