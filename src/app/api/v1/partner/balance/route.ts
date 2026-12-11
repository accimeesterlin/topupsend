/**
 * Partner API — DingConnect account balance
 * GET /api/v1/partner/balance
 *
 * Server-to-server counterpart of the balance read in
 * GET /api/v1/dashboard/balance (which requires a staff session).
 * Authenticated with an API key (scope `topup:send`); the balance is
 * read live through the key's organization's DingConnect integration
 * (DingConnectService.getBalance) and returned as
 * { amount, currency } — the partner API's existing vocabulary
 * (the top-up status response uses the same field names).
 * Partners (e.g. PGecom) use it to display the Ding balance their
 * TopUpSend integration operates against.
 */

import { NextRequest } from "next/server";
import { dbConnection, Integration } from "@topupsend/db";
import { createErrorResponse, createSuccessResponse } from "@/lib/api-response";
import { ApiException, handleApiError } from "@/lib/api-error";
import { requirePartnerApiKey } from "@/lib/auth-middleware";
import {
  createDingConnectService,
  type DingConnectBalance,
} from "@/lib/services/dingconnect.service";
import { logger } from "@/lib/logger";

export async function GET(request: NextRequest) {
  try {
    await dbConnection.connect();

    const { orgId } = await requirePartnerApiKey(request, "topup:send");

    // Get the active DingConnect integration for the key's org
    const integration = await Integration.findOne({
      orgId,
      provider: "dingconnect",
      status: "active",
    }).select("+credentials.apiKey");

    if (!integration || !integration.credentials?.apiKey) {
      return createErrorResponse(
        "No active DingConnect integration found. Please configure DingConnect first.",
        404,
      );
    }

    const dingService = createDingConnectService({
      apiKey: integration.credentials.apiKey,
    });

    let balanceData: DingConnectBalance;
    try {
      balanceData = await dingService.getBalance();
    } catch (error) {
      // The provider error carries DingConnect internals (result
      // codes, provider messages) — log it server-side and answer
      // with a clean partner error instead.
      logger.error("Partner DingConnect balance check failed", {
        orgId,
        error: error instanceof Error ? error.message : "Unknown error",
      });
      return createErrorResponse("Failed to fetch DingConnect balance.", 500);
    }

    return createSuccessResponse({
      amount: balanceData.AccountBalance,
      currency: balanceData.CurrencyCode,
    });
  } catch (error) {
    // requireApiKey throws a raw Response for rate-limit breaches.
    if (error instanceof Response) {
      return error;
    }
    if (error instanceof Error && !(error instanceof ApiException)) {
      return createErrorResponse("Failed to fetch DingConnect balance.", 500);
    }
    return handleApiError(error);
  }
}
