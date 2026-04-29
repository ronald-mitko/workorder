from fastapi import APIRouter, Query
from services.store_service import (
    get_stores, get_regions, get_districts,
    get_master_chains, get_chains, get_states,
)

router = APIRouter()


@router.get("")
def list_stores(
    region: str | None = Query(None),
    state: str | None = Query(None),
    district: str | None = Query(None),
    master_chain: str | None = Query(None),
    chain: str | None = Query(None),
    search: str | None = Query(None),
):
    return get_stores(
        region=region, state=state, district=district,
        master_chain=master_chain, chain=chain, search=search,
    )


@router.get("/regions")
def list_regions():
    return get_regions()


@router.get("/districts")
def list_districts(region: str | None = Query(None)):
    return get_districts(region=region)


@router.get("/master-chains")
def list_master_chains():
    return get_master_chains()


@router.get("/chains")
def list_chains(master_chain: str | None = Query(None)):
    return get_chains(master_chain=master_chain)


@router.get("/states")
def list_states(
    master_chain: str | None = Query(None),
    chain: str | None = Query(None),
):
    return get_states(master_chain=master_chain, chain=chain)
