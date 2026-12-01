// Templates only. There is no transport here: callers must explicitly use an
// approved outbound service. Tests assert content and must never send mail.
const templates={
 suspicious_login:{subject:'Quenvira security check: unusual sign-in activity',body:'We noticed a sign-in or session pattern that needs a quick check. If this was you, no action is needed. If not, sign out and contact CCS.'},
 verification:{subject:'Quenvira security check: additional verification requested',body:'Please verify this account activity through your normal ChatGPT sign-in before continuing with sensitive workspace changes.'},
 credential_sharing:{subject:'Quenvira fair-use notice: account access needs review',body:'Your account has signs that may indicate shared credentials or concurrent use. Each named user needs their own account. This is an advisory notice; no automatic suspension has been applied.'},
 seat_limit:{subject:'Quenvira: your named-user allowance is full',body:'Your current plan has no unreserved named-user seats. Choose an approved larger plan or deactivate an unused profile before inviting another person.'},
 upgrade_required:{subject:'Quenvira: a larger plan is required',body:'The requested change needs a larger approved named-user plan. No charge has been made and no automatic upgrade has occurred.'},
 formal_warning:{subject:'Quenvira formal fair-use warning',body:'We have recorded a formal warning about suspected subscription misuse. Review the account and contact CCS if you believe this is incorrect. You can continue to view and export records.'},
 restriction:{subject:'Quenvira account restriction',body:'A proportionate account restriction has been applied after human review. Records have not been deleted. Contact CCS to ask for review, reinstatement or an appeal.'},
 payment_failed:{subject:'Quenvira: a renewal payment needs attention',body:'A renewal payment could not be completed. Paid functionality remains available during the seven-day grace period. Update your payment details securely through Manage subscription. Viewing, recovery and export remain available.'},
 payment_dispute:{subject:'Quenvira: payment review recorded',body:'A payment dispute has been recorded for human review. No automatic suspension has been applied. Records and exports remain available. Contact CCS if you need help.'},
 refund_review:{subject:'Quenvira: refund request recorded',body:'Your refund request has been recorded for human review. No money has been moved automatically. Statutory rights remain unaffected.'},
 package_change:{subject:'Quenvira: package change recorded',body:'Your package change request has been recorded. Upgrades take effect immediately only after explicit confirmation; downgrades take effect at the next renewal.'},
 resolved:{subject:'Quenvira security review resolved',body:'The security review has been resolved. If you need help, contact CCS.'}
};
export function securityNotification(template,{businessName='your business'}={}){
 if(!Object.hasOwn(templates,template))throw Error('Unknown security notification template.');
 const value=templates[template];
 return {template,subject:value.subject,text:value.body.replace('your business',businessName)};
}
export function securityNotificationCatalog(){
 return Object.keys(templates).map(template=>({template,...templates[template]}));
}
