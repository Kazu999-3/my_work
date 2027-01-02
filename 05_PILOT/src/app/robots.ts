import type { MetadataRoute } from 'next';

// 個人用コックピットのため、検索クローラーのアクセスを一律拒否して無駄な負荷を防ぐ
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      disallow: '/',
    },
  };
}
