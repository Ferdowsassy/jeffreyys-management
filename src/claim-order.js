export function optimisticClaim(data, user, payload) {
  if (!data || !payload?.id) return data;
  const order = (data.availableOrders || []).find(item => item.id === payload.id)
    || (data.orders || []).find(item => item.id === payload.id);
  if (!order) return data;
  const employeeId = user.role === 'chef' ? payload.employeeId : user.id;
  if (!employeeId) return data;
  const shift = (data.shifts || []).find(item => item.employeeId === employeeId && !item.end);
  const claimed = {
    ...order,
    employeeId,
    shiftId: shift?.id || order.shiftId || null,
    status: 'open',
    claimedAt: order.claimedAt || new Date().toISOString(),
  };
  const orders = (data.orders || []).some(item => item.id === order.id)
    ? data.orders.map(item => item.id === order.id ? {...item, ...claimed} : item)
    : [...(data.orders || []), claimed];
  return {
    ...data,
    orders,
    availableOrders: (data.availableOrders || []).filter(item => item.id !== order.id),
  };
}
