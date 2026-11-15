import AppError from "../errors/AppError.js";
// Official Places Text Search API. Candidates stay a preview until captured as Leads.
// Contract: https://developers.google.com/maps/documentation/places/web-service/text-search
export async function searchSalesProspects({
  businessType,
  territory,
  count = 10,
}) {
  if (!process.env.GOOGLE_PLACES_API_KEY)
    throw new AppError(
      503,
      "Prospect search needs a configured Google Places connection. Manual prospect capture remains available.",
    );
  if (!territory.zipCodes?.length)
    throw new AppError(
      409,
      "The assigned territory needs postal areas before acquisition search",
    );
  const response = await fetch(
    "https://places.googleapis.com/v1/places:searchText",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": process.env.GOOGLE_PLACES_API_KEY,
        "X-Goog-FieldMask":
          "places.id,places.displayName,places.formattedAddress,places.addressComponents,places.websiteUri,places.internationalPhoneNumber,places.rating,places.googleMapsUri",
      },
      body: JSON.stringify({
        textQuery: `${businessType} in ${territory.region} ${territory.zipCodes.slice(0, 10).join(" ")}`,
        pageSize: Math.min(20, Math.max(1, Number(count) || 10)),
      }),
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!response.ok)
    throw new AppError(
      502,
      "The prospect provider could not complete this search. Check its connection and quota.",
    );
  const data = await response.json();
  return (data.places || [])
    .filter((p) => {
      const postal = p.addressComponents?.find((c) =>
        c.types?.includes("postal_code"),
      )?.longText;
      return postal && territory.zipCodes.includes(postal);
    })
    .map((p) => ({
      _id: p.id,
      name: p.displayName?.text || "",
      company: p.displayName?.text || "",
      website: p.websiteUri || "",
      phone: p.internationalPhoneNumber || "",
      address: p.formattedAddress || "",
      rating: p.rating,
      source: "lead_generator",
      providerReference: p.googleMapsUri,
      territory_id: String(territory._id),
    }));
}
