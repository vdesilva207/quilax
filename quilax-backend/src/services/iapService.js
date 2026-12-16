import { X509Certificate } from "crypto";
import { importX509, compactVerify, decodeProtectedHeader } from "jose";
import prisma from "../lib/prisma.js";
import { creditBalance } from "./balanceService.js";
import {
  packForProductId,
  totalCreditsForPack,
  IAP_CREDIT_PACKS,
} from "../constants/iapProducts.js";

const APPLE_BUNDLE_IDS = new Set(
  [
    process.env.APPLE_BUNDLE_ID,
    "com.quilax.ios",
    "com.quilax.app",
  ].filter(Boolean),
);

/** Apple Root CA - G3 (public). Pin StoreKit 2 JWS chains to this root. */
const APPLE_ROOT_CA_G3_PEM = `-----BEGIN CERTIFICATE-----
MIICQzCCAcmgAwIBAgIILcX8iNLFS5UwCgYIKoZIzj0EAwMwZzEbMBkGA1UEAwwS
QXBwbGUgUm9vdCBDQSAtIEczMSYwJAYDVQQLDB1BcHBsZSBDZXJ0aWZpY2F0aW9u
IEF1dGhvcml0eTETMBEGA1UECgwKQXBwbGUgSW5jLjELMAkGA1UEBhMCVVMwHhcN
MTQwNDMwMTgxOTA2WhcNMzkwNDMwMTgxOTA2WjBnMRswGQYDVQQDDBJBcHBsZSBS
b290IENBIC0gRzMxJjAkBgNVBAsMHUFwcGxlIENlcnRpZmljYXRpb24gQXV0aG9y
aXR5MRMwEQYDVQQKDApBcHBsZSBJbmMuMQswCQYDVQQGEwJVUzB2MBAGByqGSM49
AgEGBSuBBAAiA2IABJjpLz1AcqTtkyJygRMc3RCV8cWjTnHcFBbZDuWmBSp3ZHtf
TjjTuxxEtX/1H7YyYl3J6YRbTzBPEVoA/VhYDKX1DyxNB0cTddqXl5dvMVztK517
IDvYuVTZXpmkOlEKMaNCMEAwHQYDVR0OBBYEFLuw3qFYM4iapIqZ3r6966/ayySr
MA8GA1UdEwEB/wQFMAMBAf8wDgYDVR0PAQH/BAQDAgEGMAoGCCqGSM49BAMDA2gA
MGUCMQCD6cHEFl4aXTQY2e3v9GwOAEZLuN+yRhHFD/3meoyhpmvOwgPUnPWTxnS4
at+qIxUCMG1mihDK1A3UT82NQz60imOlM27jbdoXt2QfyFMm+YhidDkLF1vLUagM
6BgD56KyKA==
-----END CERTIFICATE-----`;

const APPLE_ROOT_CA_G3_FP256 =
  "63:34:3A:BF:B8:9A:6A:03:EB:B5:7E:9B:3F:5F:A7:BE:7C:4F:5C:75:6F:30:17:B3:A8:C4:88:C3:65:3E:91:79";

function pemFromX5cDer(b64) {
  const body = String(b64)
    .replace(/\s+/g, "")
    .match(/.{1,64}/g)
    ?.join("\n");
  if (!body) throw new Error("empty_x5c");
  return `-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----`;
}

/**
 * Require a real Apple-issued chain (leaf → … → Apple Root CA - G3).
 * Rejects self-signed leaf-only forgeries that previously verified.
 */
function assertAppleX5cChain(x5c) {
  if (!Array.isArray(x5c) || x5c.length < 2) {
    throw new Error("apple_jws_short_chain");
  }
  const certs = x5c.map((der) => new X509Certificate(pemFromX5cDer(der)));
  for (let i = 0; i < certs.length - 1; i += 1) {
    if (!certs[i].verify(certs[i + 1].publicKey)) {
      throw new Error("apple_jws_chain_broken");
    }
  }
  const root = new X509Certificate(APPLE_ROOT_CA_G3_PEM);
  const last = certs[certs.length - 1];
  if (last.fingerprint256 === APPLE_ROOT_CA_G3_FP256) return;
  if (!last.verify(root.publicKey)) {
    throw new Error("apple_jws_not_apple_rooted");
  }
}

function softLaunchAllowsSandbox() {
  return (
    String(process.env.SOFT_LAUNCH || "").toLowerCase() === "true" ||
    process.env.NODE_ENV !== "production"
  );
}

function looksLikeJws(value) {
  if (typeof value !== "string") return false;
  const parts = value.split(".");
  return parts.length === 3 && parts.every((p) => p.length > 8) && value.length > 80;
}

/**
 * Verify store purchase and credit user (idempotent on storeTransactionId).
 *
 * Production: set APPLE_IAP_SHARED_SECRET / Google Play service account.
 * Soft-launch without store creds: IAP_DEV_ACCEPT=true (non-production only)
 * accepts a client-declared transactionId after basic checks.
 */
export async function verifyAndCreditIap({
  userId,
  store,
  productId,
  storeTransactionId,
  receiptData,
}) {
  const storeNorm = String(store || "").toUpperCase();
  if (storeNorm !== "APPLE" && storeNorm !== "GOOGLE") {
    throw Object.assign(new Error("store debe ser APPLE o GOOGLE"), {
      status: 400,
    });
  }

  const pack = packForProductId(productId);
  if (!pack) {
    throw Object.assign(new Error("Producto IAP desconocido"), { status: 400 });
  }

  const txId = String(storeTransactionId || "").trim();
  if (!txId || txId.length < 6) {
    throw Object.assign(new Error("storeTransactionId inválido"), {
      status: 400,
    });
  }

  const existing = await prisma.iapPurchase.findUnique({
    where: { storeTransactionId: txId },
  });
  if (existing?.status === "CREDITED") {
    return {
      alreadyCredited: true,
      creditsGranted: existing.creditsGranted,
      purchaseId: existing.id,
    };
  }

  const verified = await verifyWithStore({
    store: storeNorm,
    productId,
    storeTransactionId: txId,
    receiptData,
  });
  if (!verified.ok) {
    await prisma.iapPurchase.upsert({
      where: { storeTransactionId: txId },
      create: {
        userId: Number(userId),
        store: storeNorm,
        productId,
        storeTransactionId: txId,
        creditsGranted: 0,
        status: "FAILED",
        rawReceipt: receiptData ? String(receiptData).slice(0, 8000) : null,
        failureReason: verified.reason || "verification_failed",
      },
      update: {
        status: "FAILED",
        failureReason: verified.reason || "verification_failed",
      },
    });
    throw Object.assign(
      new Error(verified.reason || "No se pudo verificar la compra"),
      { status: 400 },
    );
  }

  const credits = totalCreditsForPack(pack);

  return prisma.$transaction(async (tx) => {
    const row = await tx.iapPurchase.upsert({
      where: { storeTransactionId: txId },
      create: {
        userId: Number(userId),
        store: storeNorm,
        productId,
        storeTransactionId: txId,
        creditsGranted: credits,
        status: "PENDING",
        rawReceipt: receiptData ? String(receiptData).slice(0, 8000) : null,
      },
      update: {},
    });

    if (row.status === "CREDITED") {
      return {
        alreadyCredited: true,
        creditsGranted: row.creditsGranted,
        purchaseId: row.id,
      };
    }

    await creditBalance(
      userId,
      credits,
      { type: "IAP_CREDITS", currency: "EUR", withdrawable: false },
      tx,
    );

    const updated = await tx.iapPurchase.update({
      where: { id: row.id },
      data: {
        status: "CREDITED",
        creditsGranted: credits,
        creditedAt: new Date(),
        failureReason: null,
      },
    });

    return {
      alreadyCredited: false,
      creditsGranted: credits,
      purchaseId: updated.id,
      productId,
    };
  });
}

async function verifyWithStore({
  store,
  productId,
  storeTransactionId,
  receiptData,
}) {
  const allowDev =
    process.env.IAP_DEV_ACCEPT === "true" ||
    process.env.IAP_DEV_ACCEPT === "1";
  const isProd = process.env.NODE_ENV === "production";

  if (allowDev && !isProd) {
    return { ok: true, reason: "dev_accept" };
  }

  if (store === "APPLE") {
    return verifyApple({ productId, storeTransactionId, receiptData });
  }
  return verifyGoogle({ productId, storeTransactionId, receiptData });
}

/**
 * StoreKit 2 JWS (expo-iap purchaseToken). verifyReceipt returns 21002 for these.
 */
async function verifyAppleStoreKit2Jws({ productId, storeTransactionId, jws }) {
  try {
    const header = decodeProtectedHeader(jws);
    const x5c = header.x5c;
    if (!Array.isArray(x5c) || !x5c[0]) {
      return { ok: false, reason: "apple_jws_missing_x5c" };
    }
    assertAppleX5cChain(x5c);

    const leafPem = pemFromX5cDer(x5c[0]);
    const key = await importX509(leafPem, header.alg || "ES256");
    const { payload } = await compactVerify(jws, key);
    const claims = JSON.parse(new TextDecoder().decode(payload));

    const bundleId = String(claims.bundleId || "");
    if (bundleId && !APPLE_BUNDLE_IDS.has(bundleId)) {
      return { ok: false, reason: `apple_bundle_mismatch:${bundleId}` };
    }
    if (String(claims.productId) !== String(productId)) {
      return { ok: false, reason: "apple_jws_product_mismatch" };
    }
    const tx = String(claims.transactionId || "");
    const original = String(claims.originalTransactionId || "");
    const want = String(storeTransactionId);
    if (tx !== want && original !== want) {
      return { ok: false, reason: "apple_jws_transaction_mismatch" };
    }
    if (claims.revocationDate) {
      return { ok: false, reason: "apple_jws_revoked" };
    }

    const env = String(claims.environment || "");
    if (env === "Xcode") {
      return { ok: false, reason: "apple_jws_xcode_env" };
    }
    if (env === "Sandbox" && !softLaunchAllowsSandbox()) {
      return { ok: false, reason: "apple_jws_sandbox_in_prod" };
    }
    if (
      env &&
      env !== "Production" &&
      env !== "Sandbox" &&
      !softLaunchAllowsSandbox()
    ) {
      return { ok: false, reason: `apple_jws_bad_env:${env}` };
    }

    return { ok: true };
  } catch (e) {
    return {
      ok: false,
      reason: `apple_jws_invalid:${e?.message || "verify_failed"}`,
    };
  }
}

/**
 * Apple: StoreKit 2 JWS first; legacy verifyReceipt as fallback.
 */
async function verifyApple({ productId, storeTransactionId, receiptData }) {
  if (!receiptData) {
    return { ok: false, reason: "Falta receiptData de Apple" };
  }

  if (looksLikeJws(receiptData)) {
    const jwsResult = await verifyAppleStoreKit2Jws({
      productId,
      storeTransactionId,
      jws: String(receiptData).trim(),
    });
    if (jwsResult.ok) return jwsResult;
    // Fall through to legacy only if it might be a weird false-positive JWS shape
    // (almost never). Prefer returning the JWS error — 21002 is worse for UX.
    return jwsResult;
  }

  const secret = process.env.APPLE_IAP_SHARED_SECRET;
  if (!secret) {
    return {
      ok: false,
      reason:
        "APPLE_IAP_SHARED_SECRET no configurado y el recibo no es JWS StoreKit 2.",
    };
  }

  const endpoints = [
    "https://buy.itunes.apple.com/verifyReceipt",
    "https://sandbox.itunes.apple.com/verifyReceipt",
  ];

  let lastErr = "apple_verify_failed";
  for (const url of endpoints) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          "receipt-data": receiptData,
          password: secret,
          "exclude-old-transactions": true,
        }),
      });
      const json = await res.json();
      // 21007 = sandbox receipt sent to production
      if (json.status === 21007) continue;
      if (json.status !== 0) {
        lastErr = `apple_status_${json.status}`;
        continue;
      }
      const items = [
        ...(json.latest_receipt_info || []),
        ...(json.receipt?.in_app || []),
      ];
      const match = items.find(
        (it) =>
          String(it.product_id) === String(productId) &&
          (String(it.transaction_id) === String(storeTransactionId) ||
            String(it.original_transaction_id) === String(storeTransactionId)),
      );
      if (match) return { ok: true };
      lastErr = "apple_transaction_not_found";
    } catch (e) {
      lastErr = e?.message || "apple_network_error";
    }
  }
  return { ok: false, reason: lastErr };
}

/**
 * Google Play: requires service account + package name.
 * Soft-launch: return clear config error until credentials exist.
 */
async function verifyGoogle({ productId, storeTransactionId, receiptData }) {
  const packageName =
    process.env.GOOGLE_PLAY_PACKAGE_NAME || "com.quilax.app";
  if (!process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON) {
    return {
      ok: false,
      reason:
        "GOOGLE_PLAY_SERVICE_ACCOUNT_JSON no configurado. Configura Play Console o IAP_DEV_ACCEPT en desarrollo.",
    };
  }
  // Full Google Play Developer API verification can be wired when the JSON key is present.
  // For now require purchase token in receiptData and accept only with IAP_DEV_ACCEPT or future API.
  if (!receiptData) {
    return { ok: false, reason: "Falta purchaseToken (receiptData) de Google" };
  }
  void productId;
  void storeTransactionId;
  void packageName;
  return {
    ok: false,
    reason:
      "Verificación Google Play API pendiente de credenciales. Usa IAP_DEV_ACCEPT=true en desarrollo.",
  };
}

export function listIapPackages() {
  return IAP_CREDIT_PACKS.map((p) => ({
    productId: p.productId,
    credits: p.credits,
    bonus: p.bonus || 0,
    totalCredits: totalCreditsForPack(p),
    label: p.label,
  }));
}
