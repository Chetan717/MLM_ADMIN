#!/usr/bin/env bash
# Read-only. No secrets or environment dumps, no deploys, no database changes.
set -u
if ! command -v gcloud >/dev/null 2>&1; then
  echo 'Google Cloud CLI not installed. Use Cloud Console > Cloud Run functions > each function > Variables & Secrets; check RAZORPAY_MODE.' >&2
  exit 1
fi
project=mlmbooster-a4887
region=asia-south1
bad=0
for fn in paymentCatalog paymentQuote paymentCreateOrder paymentVerify paymentStatus paymentEntitlement paymentHistory paymentLegacyHistory paymentReceipt panelReconcilePayment panelPaymentOverview panelCloseUncreatedPayment panelSettlementReport panelRepairVideoCredits panelPaymentReviewIssues scanRazorpayCaptures razorpayWebhook processRazorpayWebhook reconcileRazorpayPayments; do
  if mode=$(gcloud functions describe "$fn" --gen2 --region="$region" --project="$project" --format='value(serviceConfig.environmentVariables.RAZORPAY_MODE)'); then
    printf '%-32s %s\n' "$fn" "${mode:-MISSING}"
    if [[ "$mode" != live ]]; then bad=1; fi
  else
    printf '%-32s %s\n' "$fn" 'CHECK FAILED'
    bad=1
  fi
done
if [[ "$bad" == 0 ]]; then
  echo 'All listed deployed modes are live. This does not prove key validity or individual payment settlement.'
else
  echo 'Investigate inconsistent modes or failed checks before allowing new live purchases.'
fi
exit "$bad"
