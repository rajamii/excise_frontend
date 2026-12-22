import { Component, OnDestroy, signal, ViewEncapsulation } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { MaterialModule } from '../../../shared/material.module';
import { LicenseApplicationService } from '../../../core/services/license-application.service';
import { catchError, firstValueFrom } from 'rxjs';
import { environment } from '../../../../environments/environment';
import Swal from 'sweetalert2';
import { LicenseService } from '../../../core/services/license.service';

type FinalLicenseTemplateData = {
  licenseNumber: string;
  applicationId?: string;
  renewalApplicationId?: string;
  certificateType?: string;
  licenseTitle?: string;
  licenseeName: string;
  fatherOrHusbandName: string;
  kindOfShop: string;
  addressOfBusiness: string;
  district: string;
  modeOfOperation: string;
  passportPhotoUrl: string;
  licenseFee: string;
  transactionRef: string;
  transactionDate: string;
  transactions?: { transactionRef: string; transactionDate: string }[];
  validFrom: string;
  validTo: string;
  generatedOn: string;
  applicationDateTime?: string;
  applicationYear?: string;
  financialYear?: string;
  licenseSubTitle?: string;
  additionalDetails?: string;
  miniBar?: boolean;
  miniBarQuantity?: number;
  draughtBeer?: boolean;
  pachwai?: boolean;
  // Company Collaboration specific
  collaborationRefId?: string;
  brandOwnerName?: string;
  brandOwnerCode?: string;
  brandOwnerCompanyRegId?: string;
  licenseeCompanyRegId?: string;
  licenseeAddress?: string;
  collaborationFee?: string;
  securityDeposit?: string;
  securityDepositRef?: string;
  securityDepositDate?: string;
  brandsTable?: { sl_no: number; brand_name: string; pack_size: string }[];
  brandsPages?: { sl_no: number; brand_name: string; pack_size: string }[][];
};

type TermsPage = {
  start: number;
  items: string[];
};

@Component({
  selector: 'app-final-license',
  standalone: true,
  imports: [CommonModule, MaterialModule],
  templateUrl: './final-license.component.html',
  styleUrl: './final-license.component.scss',
  encapsulation: ViewEncapsulation.None
})
export class FinalLicenseComponent implements OnDestroy {
  private readonly queryAppId = signal<string>('');
  private readonly queryAppType = signal<string>('');
  private readonly returnUrl = signal<string>('');

  readonly loading = signal<boolean>(false);
  readonly error = signal<string>('');
  readonly qrCodeUrl = signal<string>('');
  readonly photoStatus = signal<string>('');
  readonly qrStatus = signal<string>('');
  readonly licenseTitle = signal<string>('');
  readonly validationCode = signal<string>('');
  readonly validatedViaCode = signal<boolean>(false);
  readonly validationPdfUrl = signal<string>('');
  readonly terms = signal<string[]>([]);
  readonly termsPages = signal<TermsPage[]>([{ start: 1, items: [] }]);
  readonly commSignOk = signal<boolean>(true);
  readonly commSignUrl = 'assets/comm_sign.jpg';
  readonly printing = signal<boolean>(false);

  readonly printCount = signal<number>(0);
  readonly isPrintFeePaid = signal<boolean>(false);
  readonly freePrintLimit = 5;
  readonly paymentRequired = signal<boolean>(false);

  private readonly resolvedApiType = signal<'new-license' | 'license-renewal' | 'salesman-barman' | 'company-registration' | 'company-collaboration' | ''>('');

  private passportObjectUrl: string | null = null;
  private qrObjectUrl: string | null = null;
  private termsPaginating = false;
  private hasPrintedOnceInView = false;
  private loadedPrintCount: number | null = null;
  private loadedIsPrintFeePaid: boolean | null = null;
  private prePrintToken = '';

  readonly templateData = signal<FinalLicenseTemplateData>({
    licenseNumber: '',
    licenseeName: '',
    fatherOrHusbandName: '',
    kindOfShop: '',
    addressOfBusiness: '',
    district: '',
    modeOfOperation: '',
    passportPhotoUrl: '',
    licenseFee: '',
    transactionRef: '',
    transactionDate: '',
    transactions: [],
    validFrom: '',
    validTo: '',
    generatedOn: '',
    applicationYear: '',
    licenseSubTitle: '',
    brandOwnerName: '',
    brandOwnerCode: '',
    licenseeAddress: '',
    collaborationFee: '',
    securityDeposit: '',
    securityDepositRef: '',
    securityDepositDate: '',
    brandsTable: [],
    brandsPages: []
  });

  constructor(
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    private readonly licenseAppService: LicenseApplicationService,
    private readonly licenseService: LicenseService
  ) {
    this.route.queryParamMap.subscribe(params => {
      const rawAppId = String(params.get('applicationId') || '').trim();
      const normalizedAppId = rawAppId.replace(/^\s*val\s*[:\-]?\s*/i, '').trim();
      this.queryAppId.set(normalizedAppId);

      const incomingType = String(params.get('type') || '').trim();
      const inferredType = this.inferApiTypeFromId(normalizedAppId);
      // If the URL has a mismatched type (common when passing NLI/.. with license-renewal),
      // prefer the inferred type so we hit the correct final-license endpoint.
      if (inferredType && incomingType && incomingType.toLowerCase() !== inferredType) {
        this.queryAppType.set(inferredType);
      } else if (inferredType && !incomingType) {
        this.queryAppType.set(inferredType);
      } else {
        this.queryAppType.set(incomingType);
      }
      this.returnUrl.set(params.get('returnUrl') || '');

      // Per-application view state (reset when URL changes)
      this.hasPrintedOnceInView = false;
      this.loadedPrintCount = null;
      this.loadedIsPrintFeePaid = null;
      this.prePrintToken = String(params.get('prePrintToken') || '').trim();
      this.paymentRequired.set(false);

      this.loadFinalLicense();
    });
  }

  private inferApiTypeFromId(applicationId: string): 'new-license' | 'license-renewal' | 'salesman-barman' | 'company-registration' | 'company-collaboration' | '' {
    const id = String(applicationId || '').trim().toUpperCase();
    if (!id) return '';

    // Application-id prefixes
    if (id.startsWith('NLI/')) return 'new-license';
    if (id.startsWith('LIC/')) return 'license-renewal';
    if (id.startsWith('SBM/')) return 'salesman-barman';
    if (id.startsWith('RSBM/')) return 'license-renewal';
    if (id.startsWith('COMP/')) return 'company-registration';
    if (id.startsWith('CCOL/')) return 'company-collaboration';
    if (id.startsWith('RCOL/')) return 'company-collaboration';
    if (id.startsWith('CC/')) return 'company-collaboration';

    // License-id prefixes (sometimes used by mistake in the query param)
    if (id.startsWith('NA/')) return 'new-license';
    if (id.startsWith('LA/')) return 'license-renewal';
    if (id.startsWith('SB/')) return 'salesman-barman';

    return '';
  }

  get requestedFor(): string {
    const appType = this.queryAppType();
    if (!appType) return 'license-renewal';
    return appType;
  }

  private get isNewLicense(): boolean {
    const q = (this.queryAppType() || '').toLowerCase();
    if (q === 'new-license') return true;
    if (q) return false;
    return this.resolvedApiType() === 'new-license';
  }

  get isSalesmanBarman(): boolean {
    const q = (this.queryAppType() || '').toLowerCase();
    if (q === 'salesman-barman' || q === 'salesman-barman-registration') return true;
    if (q) return false;
    return this.resolvedApiType() === 'salesman-barman';
  }

  get isCompanyRegistration(): boolean {
    const q = (this.queryAppType() || '').toLowerCase();
    if (q === 'company-registration') return true;
    if (q) return false;
    return this.resolvedApiType() === 'company-registration';
  }

  get isCompanyCollaboration(): boolean {
    const q = (this.queryAppType() || '').toLowerCase();
    if (q === 'company-collaboration') return true;
    if (q) return false;
    return this.resolvedApiType() === 'company-collaboration';
  }

  get showLicenseSubTitle(): boolean {
    if (this.isSalesmanBarman) return false;
    const sub = (this.templateData().licenseSubTitle || '').trim().toUpperCase();
    return !!sub && sub !== 'COUNTER FOIL';
  }

  private loadFinalLicense(): void {
    const applicationId = this.queryAppId();
    if (!applicationId) return;

    this.loading.set(true);
    this.error.set('');
    this.licenseTitle.set('');
    this.validationCode.set('');
    this.validatedViaCode.set(false);
    this.validationPdfUrl.set('');
    this.terms.set([]);
    this.termsPages.set([{ start: 1, items: [] }]);

    const appType = (this.queryAppType() || '').toLowerCase();
    const newReq$ = this.licenseAppService.getNewFinalLicenseData(applicationId);
    const oldReq$ = this.licenseAppService.getOldFinalLicenseData(applicationId);
    const salesmanReq$ = this.licenseAppService.getSalesmanBarmanFinalLicenseData(applicationId);
    const companyReq$ = this.licenseAppService.getCompanyRegistrationFinalLicenseData(applicationId);
    const collabReq$ = this.licenseAppService.getCompanyCollaborationFinalLicenseData(applicationId);

    let req$ = oldReq$;
    if (appType === 'new-license') {
      this.resolvedApiType.set('new-license');
      req$ = newReq$;
    } else if (appType === 'salesman-barman' || appType === 'salesman-barman-registration') {
      this.resolvedApiType.set('salesman-barman');
      req$ = salesmanReq$;
    } else if (appType === 'company-registration') {
      this.resolvedApiType.set('company-registration');
      req$ = companyReq$;
    } else if (appType === 'company-collaboration') {
      this.resolvedApiType.set('company-collaboration');
      req$ = collabReq$;
    } else if (appType) {
      this.resolvedApiType.set('license-renewal');
      req$ = oldReq$;
    } else {
      this.resolvedApiType.set('new-license');
      req$ = newReq$.pipe(
        catchError(() => {
          this.resolvedApiType.set('salesman-barman');
          return salesmanReq$.pipe(
            catchError(() => {
              this.resolvedApiType.set('company-registration');
              return companyReq$.pipe(
                catchError(() => {
                  this.resolvedApiType.set('company-collaboration');
                  return collabReq$.pipe(
                    catchError(() => {
                      this.resolvedApiType.set('license-renewal');
                      return oldReq$;
                    })
                  );
                })
              );
            })
          );
        })
      );
    }

    req$.subscribe({
      next: (data: Partial<FinalLicenseTemplateData> | any) => {
        this.licenseTitle.set(String(data?.licenseTitle || data?.license_title || ''));
        this.validationCode.set(String(data?.validationCode || data?.validation_code || ''));
        this.validatedViaCode.set(Boolean(data?.validatedViaCode || data?.validated_via_code));
        this.validationPdfUrl.set(String(data?.validationPdfUrl || data?.validation_pdf_url || ''));

        const incomingTerms = Array.isArray(data?.terms) ? data.terms : [];
        const normalizedTerms = incomingTerms
          .map((t: any) => String(t || '').trim())
          .filter((t: string) => !!t);
        this.terms.set(normalizedTerms);
        this.termsPages.set([{ start: 1, items: normalizedTerms }]);
        if (!this.isSalesmanBarman && !this.isCompanyRegistration) void this.paginateTermsToPages();

        const additionalItems: string[] = [];
        const hasMiniBar = Boolean(data?.miniBar ?? data?.mini_bar);
        const miniBarQty = Number(data?.miniBarQuantity ?? data?.mini_bar_quantity ?? 0);
        if (hasMiniBar) {
          additionalItems.push(miniBarQty > 0 ? `Mini Bar (Quantity: ${miniBarQty})` : 'Mini Bar');
        }
        if (Boolean(data?.draughtBeer ?? data?.draught_beer)) {
          additionalItems.push('Draught Beer');
        }
        if (Boolean(data?.pachwai)) {
          additionalItems.push('Pachwai');
        }
        const resolvedAdditionalDetails = String(data?.additionalDetails || data?.additional_details || additionalItems.join(', '));

        this.templateData.update(current => {
          const rawAddress = String(data?.addressOfBusiness || current.addressOfBusiness || '');
          const cleanedAddress = rawAddress
            .split(',')
            .map(part => part.trim())
            .filter(part => part && !/^(null|none|undefined|nan)$/i.test(part))
            .join(', ');

          const rawTxList = Array.isArray(data?.transactions) ? data.transactions : [];
          const normalizedTxList = rawTxList
            .map((t: any) => ({
              transactionRef: String(t?.transactionRef || t?.transaction_ref || '').trim(),
              transactionDate: String(t?.transactionDate || t?.transaction_date || '').trim()
            }))
            .filter((t: { transactionRef: string; transactionDate: string }) =>
              Boolean(t.transactionRef) && !/^(null|none|undefined)$/i.test(t.transactionRef)
            );
          const fallbackTxRef = String(data?.transactionRef || current.transactionRef || '').trim();
          const fallbackTxDate = String(data?.transactionDate || current.transactionDate || '').trim();
          const resolvedTxList = normalizedTxList.length
            ? normalizedTxList
            : fallbackTxRef && !/^(null|none|undefined)$/i.test(fallbackTxRef)
              ? [{ transactionRef: fallbackTxRef, transactionDate: fallbackTxDate }]
              : (current.transactions || []);

          return {
          ...current,
          applicationId: String(data?.applicationId || data?.application_id || current.applicationId || applicationId),
          renewalApplicationId: data?.renewalApplicationId || data?.renewal_application_id || current.renewalApplicationId || '',
          certificateType: String(data?.certificateType || data?.certificate_type || current.certificateType || ''),
          licenseNumber: String(data?.licenseNumber || data?.license_id || current.licenseNumber || applicationId),
          licenseeName: String(data?.licenseeName || current.licenseeName || ''),
          fatherOrHusbandName: String(data?.fatherOrHusbandName || current.fatherOrHusbandName || ''),
          kindOfShop: String(data?.kindOfShop || current.kindOfShop || ''),
          addressOfBusiness: cleanedAddress,
          district: String(data?.district || current.district || ''),
          modeOfOperation: String(data?.modeOfOperation || current.modeOfOperation || ''),
          additionalDetails: resolvedAdditionalDetails || current.additionalDetails || '',
          miniBar: hasMiniBar,
          miniBarQuantity: miniBarQty,
          draughtBeer: Boolean(data?.draughtBeer ?? data?.draught_beer),
          pachwai: Boolean(data?.pachwai),
          passportPhotoUrl: '',
          licenseFee: String(data?.licenseFee || current.licenseFee || ''),
          transactionRef: fallbackTxRef,
          transactionDate: fallbackTxDate,
          transactions: resolvedTxList,
          validFrom: String(data?.validFrom || current.validFrom || ''),
          validTo: String(data?.validTo || current.validTo || ''),
          generatedOn: String(data?.generatedOn || current.generatedOn || ''),
          applicationDateTime: String(data?.applicationDateTime || data?.application_date_time || current.applicationDateTime || ''),
          applicationYear: String(data?.applicationYear || data?.application_year || current.applicationYear || ''),
          financialYear: String(data?.financialYear || data?.financial_year || current.financialYear || ''),
          licenseSubTitle: String(data?.licenseSubTitle || data?.license_sub_title || ''),
          // Company Collaboration specific
          collaborationRefId: String(data?.collaborationRefId || data?.collaboration_ref_id || current.collaborationRefId || data?.applicationId || data?.application_id || applicationId),
          brandOwnerName: String(data?.brandOwnerName || data?.brand_owner_name || current.brandOwnerName || ''),
          brandOwnerCode: String(data?.brandOwnerCode || data?.brand_owner_code || current.brandOwnerCode || ''),
          brandOwnerCompanyRegId: String(data?.brandOwnerCompanyRegId || data?.brand_owner_company_reg_id || current.brandOwnerCompanyRegId || data?.brandOwnerCode || ''),
          licenseeCompanyRegId: String(data?.licenseeCompanyRegId || data?.licensee_company_reg_id || current.licenseeCompanyRegId || data?.licenseNumber_bottler || data?.licenseNumber || ''),
          licenseeAddress: String(data?.licenseeAddress || data?.licensee_address || current.licenseeAddress || ''),
          collaborationFee: String(data?.collaborationFee || data?.collaboration_fee || current.collaborationFee || ''),
          securityDeposit: String(data?.securityDeposit || data?.security_deposit || current.securityDeposit || ''),
          securityDepositRef: String(data?.securityDepositRef || data?.security_deposit_ref || current.securityDepositRef || ''),
          securityDepositDate: String(data?.securityDepositDate || data?.security_deposit_date || current.securityDepositDate || ''),
          brandsTable: Array.isArray(data?.brandsTable) ? data.brandsTable.map((row: any) => ({
            sl_no: row.slNo ?? row.sl_no,
            brand_name: row.brandName ?? row.brand_name,
            pack_size: row.packSize ?? row.pack_size
          })) : (current.brandsTable || []),
          brandsPages: this.paginateBrandsTable(Array.isArray(data?.brandsTable) ? data.brandsTable.map((row: any) => ({
            sl_no: row.slNo ?? row.sl_no,
            brand_name: row.brandName ?? row.brand_name,
            pack_size: row.packSize ?? row.pack_size
          })) : (current.brandsTable || []))
          };
        });

        this.printCount.set(this.extractPrintCount(data));
        this.isPrintFeePaid.set(this.extractIsPrintFeePaid(data));

        const embeddedQr = this.extractEmbeddedQrDataUrl(data);
        if (embeddedQr) {
          this.qrCodeUrl.set(embeddedQr);
          this.qrStatus.set('QR: embedded');
        } else {
          this.loadQrCode();
        }

        const embeddedPhoto = this.extractEmbeddedPhotoDataUrl(data);
        if (embeddedPhoto) {
          this.templateData.update(current => ({
            ...current,
            passportPhotoUrl: embeddedPhoto
          }));
          this.photoStatus.set('Photo: embedded');
        } else if (!this.isCompanyRegistration && !this.isCompanyCollaboration) {
          this.photoStatus.set(data?.passportPhotoExists === false ? 'Photo: missing file' : '');
          this.loadPassportPhoto();
        } else {
          this.photoStatus.set('Photo: N/A');
        }

        void this.refreshPrintInfo();
        this.loading.set(false);
      },
      error: (err: any) => {
        const msg = err?.error?.detail || err?.error?.error || err?.message || 'Failed to load license details.';
        this.error.set(String(msg));
        this.licenseTitle.set('');
        this.validationCode.set('');
        this.validatedViaCode.set(false);
        this.validationPdfUrl.set('');
        this.terms.set([]);
        this.termsPages.set([{ start: 1, items: [] }]);
        this.loading.set(false);
      }
    });
  }

  private extractEmbeddedQrDataUrl(data: any): string {
    return String(data?.qrCodeDataUrl || data?.qr_code_data_url || '').trim();
  }

  private extractEmbeddedPhotoDataUrl(data: any): string {
    return String(data?.passportPhotoDataUrl || data?.passport_photo_data_url || '').trim();
  }

  private extractPrintCount(data: any): number {
    const raw = data?.print_count ?? data?.printCount ?? 0;
    const num = Number(raw);
    return Number.isFinite(num) ? num : 0;
  }

  private extractIsPrintFeePaid(data: any): boolean {
    return Boolean(data?.is_print_fee_paid ?? data?.isPrintFeePaid ?? false);
  }

  private getPrintIdentifier(): string {
    const licenseNumber = String(this.templateData()?.licenseNumber || '').trim();
    if (licenseNumber) return licenseNumber;
    return String(this.queryAppId() || '').trim();
  }

  private prePrintUsedStorageKey(token: string): string {
    return `final_license_preprint_used:${encodeURIComponent(String(token || '').trim())}`;
  }

  private isPrePrintTokenUsed(token: string): boolean {
    const t = String(token || '').trim();
    if (!t) return true;
    try {
      return window.sessionStorage?.getItem(this.prePrintUsedStorageKey(t)) === '1';
    } catch {
      return false;
    }
  }

  private markPrePrintTokenUsed(token: string): void {
    const t = String(token || '').trim();
    if (!t) return;
    try {
      window.sessionStorage?.setItem(this.prePrintUsedStorageKey(t), '1');
    } catch {
      // ignore
    }
  }

  private async refreshPrintInfo(): Promise<void> {
    const identifier = this.getPrintIdentifier();
    if (!identifier) return;

    try {
      const res: any = await firstValueFrom(this.licenseService.getLicenseDetail(identifier));
      const count = this.extractPrintCount(res);
      const paid = this.extractIsPrintFeePaid(res);
      this.printCount.set(count);
      this.isPrintFeePaid.set(paid);

      if (this.loadedPrintCount === null) this.loadedPrintCount = count;
      if (this.loadedIsPrintFeePaid === null) this.loadedIsPrintFeePaid = paid;
      if (this.isPrintFeePaid()) this.paymentRequired.set(false);
    } catch {
      // Not all datasets have a master License row available at first load.
      // Keep the UI functional; print endpoint will still enforce the rule.
    }
  }

  async payPrintFee(): Promise<void> {
    const identifier = this.getPrintIdentifier();
    if (!identifier) return;

    try {
      const res: any = await firstValueFrom(this.licenseService.payPrintFee(identifier));
      this.printCount.set(this.extractPrintCount(res));
      this.isPrintFeePaid.set(this.extractIsPrintFeePaid(res));
      this.paymentRequired.set(false);
      await Swal.fire('Paid', 'Print fee recorded. You can print one duplicate copy now.', 'success');
    } catch (err: any) {
      const msg = err?.error?.detail || err?.error?.error || err?.error?.message || err?.message || 'Failed to record print fee.';
      await Swal.fire('Error', String(msg), 'error');
    }
  }

  get needsPayment(): boolean {
    if (this.isSalesmanBarman || this.isCompanyRegistration || this.isCompanyCollaboration) return false;
    return this.printCount() >= this.freePrintLimit && !this.isPrintFeePaid();
  }

  get canPrint(): boolean {
    if (this.isSalesmanBarman || this.isCompanyRegistration || this.isCompanyCollaboration) return true;
    if (this.printCount() < this.freePrintLimit) return true;
    return this.isPrintFeePaid();
  }

  downloadPdf(): void {
    const directUrl = (this.validationPdfUrl() || '').trim();
    if (directUrl) {
      window.location.href = directUrl;
      return;
    }
    const code = (this.validationCode() || '').trim();
    if (!code) return;
    const url = `${environment.apiBaseUrl}/transactional/validate/license/pdf/?code=${encodeURIComponent(code)}`;
    window.location.href = url;
  }

  onCommSignError(): void {
    this.commSignOk.set(false);
  }

  private loadPassportPhoto(): void {
    const applicationId = this.queryAppId();
    if (!applicationId) return;

    if (this.passportObjectUrl) {
      URL.revokeObjectURL(this.passportObjectUrl);
      this.passportObjectUrl = null;
    }

    const req$ = this.isNewLicense
      ? this.licenseAppService.getNewFinalLicensePassportPhoto(applicationId)
      : this.isSalesmanBarman
        ? this.licenseAppService.getSalesmanBarmanFinalLicensePassportPhoto(applicationId)
      : this.licenseAppService.getOldFinalLicensePassportPhoto(applicationId);

    req$.subscribe({
      next: (blob: Blob) => {
        this.passportObjectUrl = URL.createObjectURL(blob);
        this.templateData.update(current => ({
          ...current,
          passportPhotoUrl: this.passportObjectUrl || ''
        }));
        this.photoStatus.set('Photo: loaded');
      },
      error: (err: any) => {
        const status = err?.status ? `(${err.status})` : '';
        this.templateData.update(current => ({ ...current, passportPhotoUrl: '' }));
        this.photoStatus.update(s => s || `Photo: failed ${status}`.trim());
      }
    });
  }

  private loadQrCode(): void {
    void this.loadQrCodeAsync();
  }

  private async loadQrCodeAsync(): Promise<void> {
    const applicationId = this.queryAppId();
    if (!applicationId) return;

    if (this.qrObjectUrl) {
      URL.revokeObjectURL(this.qrObjectUrl);
      this.qrObjectUrl = null;
    }

    // Clear the previous (possibly revoked) object URL immediately so repeated prints
    // don't race and render a blank/broken QR in the print preview.
    this.qrCodeUrl.set('');
    this.qrStatus.set('QR: loading');

    const req$ = this.isNewLicense
      ? this.licenseAppService.getNewFinalLicenseQrCode(applicationId)
      : this.isSalesmanBarman
        ? this.licenseAppService.getSalesmanBarmanFinalLicenseQrCode(applicationId)
      : this.isCompanyRegistration
        ? this.licenseAppService.getCompanyRegistrationFinalLicenseQrCode(applicationId)
      : this.isCompanyCollaboration
        ? this.licenseAppService.getCompanyCollaborationFinalLicenseQrCode(applicationId)
      : this.licenseAppService.getOldFinalLicenseQrCode(applicationId);

    try {
      const blob = await firstValueFrom(req$);
      this.qrObjectUrl = URL.createObjectURL(blob);
      this.qrCodeUrl.set(this.qrObjectUrl || '');
      this.qrStatus.set('QR: loaded');
    } catch (err: any) {
      const status = err?.status ? `(${err.status})` : '';
      this.qrStatus.set(`QR: failed ${status}`.trim());
      this.qrCodeUrl.set('');
    }
  }

  goBack(): void {
    const backTo = this.returnUrl();
    if (backTo) {
      this.router.navigateByUrl(backTo);
      return;
    }

    this.router.navigate(['/dashboard']);
  }

  print(): void {
    void this.printWithLoader();
  }

  private async rotateVerificationForPrint(): Promise<{ ok: boolean; reason?: 'payment' | 'not_allowed'; message?: string }> {
    const applicationId = this.queryAppId();
    if (!applicationId) return { ok: false, reason: 'not_allowed', message: 'Missing application id.' };

    if (this.isCompanyRegistration || this.isCompanyCollaboration) {
      return { ok: true };
    }

    const identifier = this.getPrintIdentifier() || applicationId;
    const req$ = this.licenseService.printLicense(identifier);

    try {
      const resp: any = await firstValueFrom(req$);

      const updatedCount = this.extractPrintCount(resp);
      this.printCount.set(updatedCount);
      this.isPrintFeePaid.set(this.extractIsPrintFeePaid(resp));
      this.paymentRequired.set(false);

      const newValidationCode = String(resp?.validationCode || resp?.validation_code || '').trim();
      const newValidationUrl = String(resp?.validationPdfUrl || resp?.validation_pdf_url || '').trim();
      if (newValidationCode) this.validationCode.set(newValidationCode);
      if (newValidationUrl) this.validationPdfUrl.set(newValidationUrl);

      // Prefer embedded QR from final-license payload (supports both camelCase/snake_case backends).
      // Fallback to the QR image endpoint if payload doesn't contain it.
      const refreshed = await this.refreshEmbeddedQrFromFinalLicense();
      if (!refreshed) {
        await this.loadQrCodeAsync();
      }
    } catch (err: any) {
      const msg = err?.error?.detail || err?.error?.error || err?.error?.message || err?.message || 'Failed to prepare print.';
      this.error.set(String(msg));

      if (Number(err?.status) === 403) {
        const feeRequired = Number(err?.error?.fee_required || 0);
        const low = String(msg || '').toLowerCase();

        if (feeRequired > 0 || low.includes('print limit') || low.includes('fee') || low.includes('payment')) {
          this.paymentRequired.set(true);
          return {
            ok: false,
            reason: 'payment',
            message: 'You have reached the free print limit. Please pay ₹500 to print a duplicate copy.'
          };
        }

        if (low.includes('not approved')) {
          this.paymentRequired.set(false);
          return { ok: false, reason: 'not_allowed', message: String(msg || 'License is not approved yet.') };
        }

        this.paymentRequired.set(false);
        return { ok: false, reason: 'not_allowed', message: String(msg || 'Printing is not allowed.') };
      }

      throw err;
    }

    return { ok: true };
  }

  private async refreshEmbeddedQrFromFinalLicense(): Promise<boolean> {
    const applicationId = this.queryAppId();
    if (!applicationId) return false;

    const req$ = this.isNewLicense
      ? this.licenseAppService.getNewFinalLicenseData(applicationId)
      : this.isSalesmanBarman
        ? this.licenseAppService.getSalesmanBarmanFinalLicenseData(applicationId)
      : this.isCompanyRegistration
        ? this.licenseAppService.getCompanyRegistrationFinalLicenseData(applicationId)
      : this.isCompanyCollaboration
        ? this.licenseAppService.getCompanyCollaborationFinalLicenseData(applicationId)
      : this.licenseAppService.getOldFinalLicenseData(applicationId);

    try {
      const data: any = await firstValueFrom(req$);
      const embeddedQr = this.extractEmbeddedQrDataUrl(data);
      if (!embeddedQr) return false;
      this.qrCodeUrl.set(embeddedQr);
      this.qrStatus.set('QR: embedded');
      return true;
    } catch {
      return false;
    }
  }

  private async waitForLicenseLoad(timeoutMs: number): Promise<void> {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      if (!this.loading()) return;
      await new Promise(resolve => window.setTimeout(resolve, 120));
    }
  }

  private async printWithLoader(): Promise<void> {
    if (this.printing()) return;

    this.printing.set(true);
    document.body.classList.add('print-prep');

    const cleanup = () => {
      document.body.classList.remove('print-prep');
      window.removeEventListener('afterprint', cleanup);
      if (!this.isSalesmanBarman && !this.isCompanyRegistration && !this.isCompanyCollaboration) void this.paginateTermsToPages();
    };

    window.addEventListener('afterprint', cleanup);

    const failSafe = window.setTimeout(() => {
      this.printing.set(false);
      cleanup();
    }, 20000);

    try {
      // If this page was opened via a "Print" action elsewhere (dashboard/dialog),
      // the backend may already have recorded the print count + rotated the token.
      // In that case, the first click here should open the browser print dialog
      // without incrementing print_count again.
      const shouldSkipBackendPrint =
        !this.hasPrintedOnceInView &&
        !!this.prePrintToken &&
        !this.isPrePrintTokenUsed(this.prePrintToken);

      if (!shouldSkipBackendPrint) {
        const prep = await this.rotateVerificationForPrint();
        if (!prep.ok) {
          this.printing.set(false);
          cleanup();
          await this.waitForNextFrame();
          const title = prep.reason === 'payment' ? 'Payment Required' : 'Not allowed';
          await Swal.fire(title, String(prep.message || ''), prep.reason === 'payment' ? 'warning' : 'info');
          return;
        }
      }

      await this.waitForNextFrame();
      await this.waitForNextFrame();
      if (!this.isSalesmanBarman && !this.isCompanyRegistration && !this.isCompanyCollaboration) await this.paginateTermsToPages();
      await this.waitForTemplateAssets(7000);
      await this.waitForAssets(7000);

      // Hide loader once everything is ready, then trigger print.
      this.printing.set(false);
      await this.waitForNextFrame();
      await this.waitForNextFrame();
      window.print();
      this.hasPrintedOnceInView = true;
      if (shouldSkipBackendPrint) this.markPrePrintTokenUsed(this.prePrintToken);
    } finally {
      window.clearTimeout(failSafe);
    }
  }

  private async paginateTermsToPages(): Promise<void> {
    if (this.termsPaginating) return;
    this.termsPaginating = true;

    try {
      // Let Angular paint the terms once before we start measuring.
      await this.waitForNextFrame();
      await this.waitForNextFrame();

      let pages = this.normalizeTermsPages(this.termsPages());

      for (let guard = 0; guard < 800; guard++) {
        await this.waitForNextFrame();

        const pageEls = Array.from(document.querySelectorAll<HTMLElement>('section.page.terms-page'));
        if (!pageEls.length) break;

        let moved = false;

        for (let i = 0; i < pageEls.length; i++) {
          const el = pageEls[i];
          if (!pages[i]) pages[i] = { start: 1, items: [] };

          // Move terms to the next page until the current page fits.
          while (el.scrollHeight > el.clientHeight + 1 && pages[i].items.length > 0) {
            if (!pages[i + 1]) pages[i + 1] = { start: 1, items: [] };
            const last = pages[i].items.pop();
            if (!last) break;
            pages[i + 1].items.unshift(last);
            pages = this.normalizeTermsPages(pages);
            this.termsPages.set(pages);
            moved = true;
            await this.waitForNextFrame();
          }

          // If even with zero terms it overflows, there's nothing we can paginate here.
          if (el.scrollHeight > el.clientHeight + 1 && pages[i].items.length === 0) {
            break;
          }
        }

        if (!moved) break;
      }
    } finally {
      this.termsPaginating = false;
    }
  }

  private normalizeTermsPages(pages: TermsPage[]): TermsPage[] {
    const cleaned = pages.map(p => ({ start: 1, items: Array.isArray(p.items) ? [...p.items] : [] }));
    // Keep at least one page so the UI stays stable.
    const nonEmpty = cleaned.some(p => p.items.length) ? cleaned.filter(p => p.items.length) : [{ start: 1, items: [] }];

    let start = 1;
    return nonEmpty.map(p => {
      const out = { start, items: p.items };
      start += p.items.length;
      return out;
    });
  }

  private waitForNextFrame(): Promise<void> {
    return new Promise(resolve => window.requestAnimationFrame(() => resolve()));
  }

  private async waitForAssets(timeoutMs: number): Promise<void> {
    const timeout = new Promise<void>(resolve => window.setTimeout(resolve, timeoutMs));

    const fontReady = (document as any).fonts?.ready instanceof Promise ? (document as any).fonts.ready : Promise.resolve();

    const images = Array.from(document.querySelectorAll('img'));
    const imagePromises = images.map(img => {
      const anyImg = img as any;
      if (typeof anyImg.decode === 'function') {
        return anyImg.decode().catch(() => undefined);
      }

      if (img.complete) return Promise.resolve();

      return new Promise<void>(resolve => {
        const done = () => resolve();
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
      });
    });

    await Promise.race([Promise.all([fontReady, ...imagePromises]).then(() => undefined), timeout]);
  }

  private async waitForTemplateAssets(timeoutMs: number): Promise<void> {
    const startedAt = Date.now();

    const isQrReady = () => {
      const status = (this.qrStatus() || '').toLowerCase();
      return !!this.qrCodeUrl() || status.includes('loaded') || status.includes('embedded') || status.includes('failed');
    };

    const isPhotoReady = () => {
      const status = (this.photoStatus() || '').toLowerCase();
      return (
        !!this.templateData().passportPhotoUrl ||
        status.includes('loaded') ||
        status.includes('embedded') ||
        status.includes('missing') ||
        status.includes('failed')
      );
    };

    while (Date.now() - startedAt < timeoutMs) {
      if (!this.loading() && isQrReady() && isPhotoReady()) return;
      await new Promise(resolve => window.setTimeout(resolve, 120));
    }
  }

  ngOnDestroy(): void {
    if (this.passportObjectUrl) URL.revokeObjectURL(this.passportObjectUrl);
    if (this.qrObjectUrl) URL.revokeObjectURL(this.qrObjectUrl);
  }

  /** Splits a flat brands array into pages (max 15 rows per page for print layout). */
  paginateBrandsTable(brands: { sl_no: number; brand_name: string; pack_size: string }[]): { sl_no: number; brand_name: string; pack_size: string }[][] {
    if (!brands || brands.length === 0) return [[]];
    const pageSize = 15;
    const pages: { sl_no: number; brand_name: string; pack_size: string }[][] = [];
    for (let i = 0; i < brands.length; i += pageSize) {
      pages.push(brands.slice(i, i + pageSize));
    }
    return pages;
  }
}
