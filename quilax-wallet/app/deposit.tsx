import { Redirect } from 'expo-router';
import { isFromIosApp } from '@/lib/iosAppSession';

/** Soft-launch: Stripe card deposits paused → manual IBAN transfer.
 *  iOS app SSO: no deposits (App Store 3.1.1) → home. */
export default function DepositRedirect() {
  if (isFromIosApp()) {
    return <Redirect href="/" />;
  }
  return <Redirect href="/deposit-manual" />;
}
