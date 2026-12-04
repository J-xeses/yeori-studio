import { NextResponse } from 'next/server'
import bcrypt from 'bcryptjs'
import { sql } from '@/lib/db'

export async function POST(req: Request) {
  const { email, password } = await req.json()

  if (typeof email !== 'string' || typeof password !== 'string' || password.length < 8) {
    return NextResponse.json({ error: '이메일과 8자 이상 비밀번호를 입력하세요.' }, { status: 400 })
  }

  const existing = await sql`select id from users where email = ${email}`
  if (existing.length > 0) {
    return NextResponse.json({ error: '이미 가입된 이메일입니다.' }, { status: 409 })
  }

  const passwordHash = await bcrypt.hash(password, 10)
  await sql`insert into users (email, password_hash) values (${email}, ${passwordHash})`

  return NextResponse.json({ ok: true })
}
