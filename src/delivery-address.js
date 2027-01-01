import {winorderPlaceId} from '../shared/winorder-fields.js';

export function deliveryAddressMissing(order) {
  if (!order || order.noAddress) return false;
  return !!(order.reviewIssues?.includes('Lieferadresse ergänzen') || winorderPlaceId(order.address) || !String(order.address || '').trim() || !String(order.city || '').trim());
}
