from .models import Country, KybRequirement


def required_documents(country: Country, category: str) -> list[str]:
    rows = KybRequirement.objects.filter(country=country, required=True, category__in=["", category])
    order = ["CERTIFICATE_OF_INCORPORATION", "BUSINESS_PERMIT", "TAX_CERTIFICATE", "OWNER_ID", "PROOF_OF_ADDRESS"]
    types = {r.document_type for r in rows}
    return [t for t in order if t in types] + sorted(types - set(order))
