// Everything Danbot can DO in Flow. Each action is one the Flow dashboard already uses; Danbot calls the same secured n8n doors,
// signed in as the person asking, so the same role checks and audit trail apply.
//   risk:  'normal'   - do it once the person has asked for it or agreed
//          'critical' - show what will happen first and get a clear yes (preview, then confirm)
//          'email'    - sends something outside the company; off unless DANBOT_EMAIL_ACTIONS is 'on'
// Format: [path, action, risk, 'params', 'what it does']
const A = [
  // exceptions
  ['exceptions', 'assign', 'normal', 'exception_id, owner, note', 'Give an exception an owner'],
  ['exceptions', 'status', 'normal', 'exception_id, status, note', 'Change an exception status'],
  ['exceptions', 'note', 'normal', 'exception_id, note, is_action', 'Add a note to an exception'],
  ['exceptions', 'resolve', 'normal', 'exception_id, method, note', 'Mark an exception resolved and say how'],
  ['exceptions', 'raise', 'normal', 'category, severity, description, links, owner, deadline, blocks', 'Raise a new exception'],
  ['exceptions', 'link_comm', 'normal', 'exception_id, communication_id', 'Link a message to an exception'],
  ['exceptions', 'write_off', 'critical', 'exception_id, reason, financial_impact', 'Write an exception off (manager or admin)'],
  ['exceptions', 'cancel', 'critical', 'exception_id, reason', 'Cancel an exception (manager or admin)'],
  ['exceptions', 'reopen', 'critical', 'exception_id, reason', 'Reopen a closed exception (manager or admin)'],
  // orders and production
  ['operations', 'hold', 'normal', 'order_id, reason', 'Put an order on hold'],
  ['operations', 'release', 'normal', 'order_id, reason', 'Release an order from hold'],
  ['operations', 'priority', 'normal', 'order_id, priority, reason', 'Change an order priority (manager or admin)'],
  ['operations', 'pack_done', 'normal', 'order_id', 'Mark an order as packed'],
  ['operations', 'pack_undo', 'normal', 'order_id, reason', 'Undo packed'],
  ['operations', 'review_changes', 'normal', 'order_id, status, reason', 'Review changes made to an order after it started'],
  ['operations', 'assign_operator', 'normal', 'order_id, method, operator_id', 'Assign a worker to an order (planner)'],
  ['operations', 'assign_machine', 'normal', 'order_id, method, machine_id, reason', 'Choose a machine for an order (planner)'],
  ['operations', 'set_scope', 'critical', 'order_id, scope, reason', 'Change what part of an order is in scope (manager or admin)'],
  // waste, claims
  ['operations', 'waste_record', 'normal', 'stage, cause, party, qty, sku, product_name, order_ref, reason, replacement', 'Record waste or loss'],
  ['operations', 'waste_decide', 'critical', 'ref, approve, reason', 'Approve or reject waste (manager or admin)'],
  ['operations', 'waste_recover', 'normal', 'ref, amount, claim, reason', 'Record money recovered for waste (manager or admin)'],
  ['operations', 'waste_replacement', 'normal', 'ref', 'Ask for a replacement for wasted items'],
  ['operations', 'claim_open', 'normal', 'code, kind, value, note', 'Open a courier claim (manager or admin)'],
  ['operations', 'claim_update', 'normal', 'claim, status, recovered, note', 'Update a courier claim (manager or admin)'],
  // dispatch
  ['operations', 'dispatch_pack', 'critical', 'order_id, override, parcels, weights, carrier, service, note', 'Pack an order for dispatch'],
  ['operations', 'dispatch_printed', 'normal', 'order_id, reason', 'Mark dispatch labels printed'],
  ['operations', 'dispatch_tracking', 'normal', 'order_id, carrier, tracking, parcel_no', 'Add tracking to a parcel'],
  ['operations', 'dispatch_handover', 'critical', 'label, override', 'Hand a parcel to the courier'],
  ['operations', 'dispatch_cancel', 'critical', 'order_id, reason', 'Cancel a dispatch'],
  // proofs and artwork
  ['operations', 'proof_create', 'normal', 'order_id, artwork_ids, storage_path, file_name, note', 'Create a customer proof (planner)'],
  ['operations', 'proof_respond', 'normal', 'proof_id, outcome, by, note, evidence', 'Record the customer answer to a proof (planner)'],
  ['operations', 'proof_withdraw', 'normal', 'proof_id, reason', 'Withdraw a proof (planner)'],
  ['artwork', 'validate', 'normal', 'order_id', 'Check an order artwork is complete'],
  ['artwork', 'set_approval', 'normal', 'artwork_id, status, note', 'Approve or reject artwork'],
  ['artwork', 'build_pack', 'normal', 'order_id, producer_id, movement_id', 'Build the job pack for a decorator'],
  ['artwork', 'mark_pack_sent', 'normal', 'pack_id', 'Record a job pack as sent'],
  // producers and movements
  ['producer-risk', 'record_contact', 'normal', 'producer_id, note', 'Note a contact with a decorator'],
  ['producer-risk', 'suspend', 'critical', 'producer_id, reason', 'Stop a decorator taking work (manager or admin)'],
  ['producer-risk', 'resume', 'critical', 'producer_id, reason', 'Let a decorator take work again (manager or admin)'],
  ['movements', 'create_movement', 'normal', 'producer_id, items, type, carrier, notes', 'Create a movement of goods to a decorator'],
  ['movements', 'cancel_movement', 'critical', 'code, reason', 'Cancel a movement'],
  ['movements', 'resolve_discrepancy', 'normal', 'id, note, resolution', 'Resolve a decorator discrepancy (manager or admin)'],
  // quality
  ['quality', 'record_check', 'normal', 'check_id, order_id, gate, units_checked, units_failed, results, defect_type, cause, notes', 'Record a quality check'],
  ['quality', 'open_rework', 'normal', 'order_id, order_line_id, units, defect_type, cause, outcome, notes', 'Open a rework job'],
  // warehouse
  ['warehouse', 'suggest_bin', 'normal', 'order_id, units', 'Suggest the best bin for an order'],
  ['warehouse', 'assign_bin', 'normal', 'order_id, bin_code, override, units, reason', 'Put an order into a bin'],
  ['warehouse', 'move_order', 'normal', 'order_id, from_bin, to_bin, override, reason', 'Move an order between bins'],
  ['warehouse', 'release_bin', 'normal', 'bin_code, order_id, reason', 'Empty a bin for an order'],
  ['warehouse', 'set_stock_location', 'normal', 'sku, location', 'Set where a product lives'],
  // purchasing (managers and admins)
  ['purchasing', 'requirements', 'normal', 'order_ids', 'Work out what to buy for orders (read only)'],
  ['purchasing', 'create_po_for_orders', 'critical', 'supplier_id, order_ids, options', 'Create a purchase order covering orders'],
  ['purchasing', 'create_po', 'critical', 'supplier_id, lines, options', 'Create a purchase order from lines'],
  ['purchasing', 'approve_po', 'critical', 'po_id, reason', 'Approve a purchase order'],
  ['purchasing', 'send_po', 'email', 'po_id', 'Send a purchase order to the supplier'],
  ['purchasing', 'acknowledge_po', 'normal', 'po_id, expected_delivery, supplier_ref', 'Record the supplier has acknowledged a PO'],
  ['purchasing', 'cancel_po', 'critical', 'po_id, reason', 'Cancel a purchase order'],
  ['purchasing', 'remove_po_line', 'critical', 'line_id, reason', 'Remove a line from a purchase order'],
  ['purchasing', 'resolve_discrepancy', 'normal', 'discrepancy_id, resolution, note, replacement_date', 'Resolve a supplier delivery discrepancy'],
  ['purchasing', 'invoice_record', 'normal', 'po_id, invoice_ref, invoice_date, net_total, vat_total, note', 'Record a supplier invoice against a PO'],
  ['purchasing', 'invoice_resolve', 'critical', 'invoice_id, resolution, reason', 'Resolve a supplier invoice problem'],
  ['purchasing', 'comm_edit', 'normal', 'communication_id, subject, body, to', 'Edit a drafted supplier message'],
  ['purchasing', 'comm_approve', 'email', 'communication_id', 'Approve and send a supplier message'],
  ['purchasing', 'comm_cancel', 'normal', 'communication_id', 'Cancel a drafted supplier message'],
  ['purchasing', 'comm_resend', 'email', 'communication_id', 'Resend a supplier message'],
  // pre-production
  ['dtf', 'build_order', 'critical', 'order_ids, note, delivery', 'Build a DTF print order for orders'],
  ['dtf', 'receive', 'normal', 'batch_id, item_ids', 'Receive a DTF batch'],
  ['dtf', 'receive_qty', 'normal', 'batch_id, lines, note, flag_shortage', 'Receive a DTF batch by quantity'],
  ['dtf', 'embroidery_check', 'normal', 'order_id, checked, note', 'Tick an order embroidery check'],
  ['dtf', 'emb_status', 'normal', 'design_id, to', 'Move an embroidery design to a new status'],
  ['dtf', 'emb_approve', 'normal', 'design_id', 'Approve an embroidery design']
];

export const CATALOGUE = A.map(([path, action, risk, params, what]) => ({ path, action, risk, params: params.split(',').map((s) => s.trim()), what }));
export const findAction = (path, action) => CATALOGUE.find((a) => a.path === path && a.action === action);
export function listActions(filter) {
  const f = String(filter || '').toLowerCase();
  return CATALOGUE.filter((a) => !f || `${a.path} ${a.action} ${a.what}`.toLowerCase().includes(f));
}
