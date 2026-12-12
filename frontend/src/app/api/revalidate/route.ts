import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { API_BASE_URL } from '@/utils/ssrApi';

async function isAuthorized(req: NextRequest, bodySecret?: string): Promise<boolean> {
  const configuredSecret = process.env.REVALIDATE_SECRET;
  const headerSecret = req.headers.get('x-revalidate-secret');
  if (configuredSecret && (headerSecret === configuredSecret || bodySecret === configuredSecret)) {
    return true;
  }

  // Fallback: verify authenticated admin user via Railway cookie
  const cookieHeader = req.headers.get('cookie');
  if (!cookieHeader) return false;
  try {
    const authRes = await fetch(`${API_BASE_URL}/auth/me`, {
      headers: { Cookie: cookieHeader },
      cache: 'no-store',
    });
    if (!authRes.ok) return false;
    const user = await authRes.json();
    return user?.role === 'admin' || user?.role === 'superadmin';
  } catch {
    return false;
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const authorized = await isAuthorized(req, body?.secret);
    if (!authorized) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    const paths: string[] = [];
    if (typeof body?.path === 'string' && body.path.startsWith('/')) {
      revalidatePath(body.path);
      paths.push(body.path);
    }
    if (body?.slug) {
      const novelPath = `/novel/${body.slug}`;
      revalidatePath(novelPath);
      paths.push(novelPath);
      if (body?.chapterNumber) {
        const chPath = `/novel/${body.slug}/chapter/${body.chapterNumber}`;
        revalidatePath(chPath);
        paths.push(chPath);
      }
    }

    return NextResponse.json({ revalidated: true, paths });
  } catch (err: any) {
    return NextResponse.json({ message: err?.message || 'Revalidation failed' }, { status: 500 });
  }
}
