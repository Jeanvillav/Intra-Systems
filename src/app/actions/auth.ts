"use server";

import { cookies } from "next/headers";
import {
  ADMIN_COOKIE,
  ADMIN_SESSION_MAX_AGE,
  createAdminSessionToken,
  isAdminPasswordValid,
  verifyAdminSessionToken,
} from "@/lib/adminSession";

export async function loginAdmin(password: string) {
  if (!process.env.ADMIN_PASSWORD) {
    console.error("ADMIN_PASSWORD is not set; admin login is disabled.");
    return { success: false, error: "Acceso de administrador no configurado" };
  }

  if (!isAdminPasswordValid(password)) {
    // Small delay to slow down brute-force attempts.
    await new Promise((resolve) => setTimeout(resolve, 500));
    return { success: false, error: "Contraseña incorrecta" };
  }

  const token = createAdminSessionToken();
  if (!token) {
    return { success: false, error: "Acceso de administrador no configurado" };
  }

  const cookieStore = await cookies();
  cookieStore.set(ADMIN_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: ADMIN_SESSION_MAX_AGE,
    path: "/",
  });
  return { success: true };
}

export async function checkAuth() {
  const cookieStore = await cookies();
  return verifyAdminSessionToken(cookieStore.get(ADMIN_COOKIE)?.value);
}
