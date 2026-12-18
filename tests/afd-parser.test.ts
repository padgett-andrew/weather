import { describe, expect, it } from "vitest";
import { parseAfd } from "@/services/domain/afd-parser";

const MPX_AFD_FIXTURE = `
000
FXUS63 KMPX 201500
AFDMPX

Area Forecast Discussion
National Weather Service Twin Cities/Chanhassen MN
900 AM CST Fri Nov 20 2026

.KEY MESSAGES...

- Fast-moving Alberta clipper brings 2 to 4 inches of fluffy snow
  late tonight into Saturday morning.

- Arctic front drops temperatures into the single digits by Sunday
  morning with wind chills near -10F.

.SHORT TERM...(Today through Saturday)
Issued at 900 AM CST Fri Nov 20 2026

High clouds thicken ahead of an approaching clipper diving out of
Manitoba. Forecast soundings at KMSP show a deep dendritic growth
zone with 850 hPa temperatures near -12C, supporting 15:1 ratios.

.LONG TERM...(Sunday through Thursday)
Issued at 900 AM CST Fri Nov 20 2026

Northwest flow persists into early next week with dry and cold
conditions before moderating by Wednesday.

.AVIATION...(For the 18Z TAFS through 18Z Saturday Afternoon)
Issued at 1145 AM CST Fri Nov 20 2026

VFR this afternoon deteriorating to IFR in light snow after 06Z.

$$

DISCUSSION...BPH
`;

describe("NWS MPX AFD parser", () => {
  it("extracts key messages, short term, long term, aviation, and forecaster", () => {
    const parsed = parseAfd(MPX_AFD_FIXTURE, {
      productId: "test-mpx-afd-1",
      issuingOffice: "KMPX",
      issuedAt: "2026-11-20T15:00:00Z",
    });

    expect(parsed.keyMessages).toContain("Fast-moving Alberta clipper");
    expect(parsed.keyMessages).toContain("Arctic front drops temperatures");
    expect(parsed.shortTerm).toContain("deep dendritic growth zone");
    expect(parsed.longTerm).toContain("Northwest flow persists");
    expect(parsed.aviation).toContain("deteriorating to IFR");
    expect(parsed.forecaster).toBe("BPH");
    expect(parsed.sections).toHaveLength(4);
  });
});
