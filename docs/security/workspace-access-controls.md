# Member enrollment and Personal Desk controls

An owner or admin with an AAL2 session can enroll a known Shadowroot account UUID from Administration. The transaction creates an active viewer membership, records an enrollment audit event, and gives that account its own Personal Desk in the same tenant. No separate organization, administrator privileges, or email invitation is created. New identities must first be provisioned through an authorized identity flow. An existing membership is never overwritten by enrollment.

| Model | Applied control | Coverage |
|---|---|---|
| RBAC | Active owner/admin and memberships:manage permission for enrollment; AAL2 for this action; least-privilege viewer for the member | Controlled enrollment endpoint and existing tenant permissions |
| Bell–LaPadula | Personal Desk content and its audit history are account-confidential. Reads and writes stay within the same tenant and account. No administrator exception or lower-classification export of desk content is provided. | Personal Desk and its audit history. A full confidentiality-label lattice across OS resources has not been implemented. |
| Biba | Member-entered desk records are self-managed and do not update trusted membership or role data. Only the authenticated, explicitly authorized high-assurance enrollment procedure writes membership data in this flow. | Personal Desk and controlled enrollment. System-wide integrity labels and endorsement are separate work. |
| Clark–Wilson | Enrollment and desk edits use validated transactions. The enrollee cannot enroll themselves, and enrollment cannot overwrite a membership or grant a privileged role. Desk changes and corresponding audit events commit together. | These procedures only. Dual approval for privileged role assignments is not added by this change. |

Successful Personal Desk inserts and updates create append-only revision records with tenant, account, operation and server timestamp. Normal runtime roles cannot update or delete audit rows or append forged records directly. Desk text, transaction amounts, or credentials are not copied into the trail. Existing records start producing events on their next successful write. Older history is not reconstructed. Existing domain logs are retained. Coverage of all other OS mutation paths is not claimed.

## Post-quantum audit verification

The optional audit download signs the exact UTF-8 payload bytes using Node's ML-DSA-65 implementation (NIST FIPS 204). The deployment requires a Node runtime with ML-DSA support and a server-only PKCS#8 private key in PERSONAL_AUDIT_ML_DSA_PRIVATE_KEY. When the key is absent, signed downloads are disabled and ordinary history still works. Give verifiers the public key and trusted SHA-256 fingerprint independently; they must compare the fingerprint, verify the signature over the unmodified payload bytes, and check the tenant, account, and export time. The export covers up to the most recent 100 records at the time of export. Signing does not guarantee that a snapshot is current or complete forever.

Keep the private key out of repository files and logs. Use an approved key-management process for provisioning, rotation and retention of historical public verification keys. Existing TLS, authentication, and database encryption are unchanged. This is post-quantum signature support for audit exports, not quantum key distribution or a platform-wide post-quantum deployment.
