import { fullFirmAddress } from '../../lib/siToHbl';
import { getStoredWorkspaceOwner, isWorkspaceReloading, workspaceOwnerForUser } from '../../lib/tenantWorkspace';
import React, { useState, useRef, useEffect } from 'react';
import {
  Ship,
  Mail,
  Phone,
  User,
  Lock,
  Eye,
  EyeOff,
  Building2,
  CheckCircle,
  AlertCircle,
  ArrowRight,
  ArrowLeft,
  RotateCcw,
  ShieldCheck,
  Check,
  Smartphone,
  ExternalLink
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { supabase } from '../../services/supabase';
import {
  sendRegistrationEmailOtp,
  resendRegistrationEmailOtp,
  verifyRegistrationEmailOtp,
  setUserPassword,
  saveFirmDetails,
  syncUserToDatabase,
  FirmDetailsPayload
} from '../../services/authService';
import {
  validateGSTIN,
  validatePAN,
  validateIEC,
  validateEmail,
  validatePhoneIN,
  normalizePhoneIN
} from '../../utils/validators';

interface RegisterPageProps {
  onNavigateToLogin: () => void;
  onNavigateToLanding?: () => void;
  initialStep?: RegistrationStep;
  forcedComplianceMessage?: string;
}

export type RegistrationStep = 'CONTACT' | 'OTP' | 'PASSWORD' | 'FIRM' | 'SUCCESS';

export const RegisterPage: React.FC<RegisterPageProps> = ({
  onNavigateToLogin,
  initialStep = 'CONTACT',
  forcedComplianceMessage
}) => {
  const { showToast, setAuthSession, updateCurrentUser, updateFirmDetails, setActiveView, currentUser, firmDetails, isAuthenticated, logout } = useApp();

  const handleGoToLogin = () => {
    try {
      sessionStorage.removeItem('maps_staged_reg');
    } catch {}
    if (logout) {
      logout();
    }
    if (onNavigateToLogin) {
      onNavigateToLogin();
    } else {
      setActiveView('login');
    }
  };

  // Current registration flow step (preserves in-progress wizard steps across remounts)
  const [currentStep, setCurrentStep] = useState<RegistrationStep>(() => {
    if (initialStep && initialStep !== 'CONTACT') return initialStep;

    try {
      const stagedRaw = sessionStorage.getItem('maps_staged_reg');
      if (stagedRaw) {
        const staged = JSON.parse(stagedRaw);
        if (staged.otpVerified && !staged.passwordSet) return 'PASSWORD';
        if (staged.otpVerified && staged.passwordSet) return 'FIRM';
        if (staged.email) return 'OTP';
      }
    } catch {}

    if (isAuthenticated) return 'FIRM';
    return 'CONTACT';
  });
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(forcedComplianceMessage || null);
  const [showSignInRedirect, setShowSignInRedirect] = useState(false);

  // Step 1: Contact info (restored from staged registration session if available)
  const [fullName, setFullName] = useState(() => {
    try {
      const stagedRaw = sessionStorage.getItem('maps_staged_reg');
      return stagedRaw ? JSON.parse(stagedRaw).fullName || '' : '';
    } catch { return ''; }
  });
  const [email, setEmail] = useState(() => {
    try {
      const stagedRaw = sessionStorage.getItem('maps_staged_reg');
      return stagedRaw ? JSON.parse(stagedRaw).email || '' : '';
    } catch { return ''; }
  });
  const [phone, setPhone] = useState(() => {
    try {
      const stagedRaw = sessionStorage.getItem('maps_staged_reg');
      return stagedRaw ? JSON.parse(stagedRaw).phone || '' : '';
    } catch { return ''; }
  });

  // Step 2: 8-digit OTP inputs
  const [otpDigits, setOtpDigits] = useState<string[]>(Array(8).fill(''));
  const otpInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [countdown, setCountdown] = useState<number>(60);
  const [canResend, setCanResend] = useState<boolean>(false);

  // Step 3: Password setup
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Step 4: Firm / Company Details (Clean placeholders only - no pre-filled text)
  const [firmLegalName, setFirmLegalName] = useState('');
  const [firmTradeName, setFirmTradeName] = useState('');
  const [businessType, setBusinessType] = useState<FirmDetailsPayload['businessType']>('nvocc');
  const [gstin, setGstin] = useState('');
  const [pan, setPan] = useState('');
  const [iec, setIec] = useState('');
  const [cin, setCin] = useState('');
  const [primaryPort, setPrimaryPort] = useState(''); // C9: no INMUN1 default — the company picks its own base
  const [registeredAddress, setRegisteredAddress] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [pincode, setPincode] = useState('');
  const [firmEmail, setFirmEmail] = useState('');
  const [firmPhone, setFirmPhone] = useState('');
  const [website, setWebsite] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [ifsc, setIfsc] = useState('');

  // Cached verified session after OTP
  const [verifiedSession, setVerifiedSession] = useState<{ user: any; session: any } | null>(null);

  // OTP Countdown Timer
  useEffect(() => {
    let timer: any;
    if (currentStep === 'OTP' && countdown > 0) {
      timer = setInterval(() => {
        setCountdown(prev => {
          if (prev <= 1) {
            setCanResend(true);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [currentStep, countdown]);

  // Focus first OTP input when reaching OTP step
  useEffect(() => {
    if (currentStep === 'OTP') {
      setTimeout(() => {
        otpInputRefs.current[0]?.focus();
      }, 150);
    }
  }, [currentStep]);

  // -------------------------------------------------------------
  // STEP 1: Send 8-digit OTP to user's Official Email
  // -------------------------------------------------------------
  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setShowSignInRedirect(false);

    // 1. Mandatory Official Email validation
    const emailValidation = validateEmail(email);
    if (!emailValidation.isValid) {
      setErrorMessage(emailValidation.message);
      return;
    }

    // 2. Mandatory Mobile Phone validation (unique user identifier)
    const phoneValidation = validatePhoneIN(phone);
    if (!phoneValidation.isValid) {
      setErrorMessage(phoneValidation.message);
      return;
    }

    // 3. Mandatory Full Legal Name validation
    if (!fullName.trim()) {
      setErrorMessage('Please provide your full legal name.');
      return;
    }

    setIsLoading(true);
    try {
      const cleanEmail = email.trim().toLowerCase();
      const normalizedPhone = phoneValidation.normalized || normalizePhoneIN(phone);
      const result = await sendRegistrationEmailOtp(cleanEmail, {
        fullName: fullName.trim(),
        phone: normalizedPhone
      });

      if (!result.success) {
        setErrorMessage(result.error || 'The code could not be sent to that e-mail. Try again.');
        if (result.error && result.error.includes('already registered')) {
          setShowSignInRedirect(true);
        }
        setIsLoading(false);
        return;
      }

      setEmail(cleanEmail);
      showToast(
        'success',
        'Code sent',
        `We sent a code to ${cleanEmail}`
      );

      setCountdown(60);
      setCanResend(false);
      setOtpDigits(Array(8).fill(''));
      setCurrentStep('OTP');
    } catch (err: any) {
      setErrorMessage(err?.message || 'Could not reach the server. Check your internet and try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendForExistingSignup = async () => {
    const cleanEmail = email.trim().toLowerCase();
    const emailValidation = validateEmail(cleanEmail);
    if (!emailValidation.isValid) {
      setErrorMessage(emailValidation.message);
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    const result = await resendRegistrationEmailOtp(cleanEmail);
    setIsLoading(false);

    if (result.success) {
      setEmail(cleanEmail);
      setShowSignInRedirect(false);
      try {
        const normalizedPhone = normalizePhoneIN(phone);
        sessionStorage.setItem('maps_staged_reg', JSON.stringify({
          email: cleanEmail,
          phone: normalizedPhone,
          fullName: fullName.trim(),
          otpVerified: false,
          passwordSet: false,
        }));
      } catch {}
      setCountdown(60);
      setCanResend(false);
      setOtpDigits(Array(8).fill(''));
      setCurrentStep('OTP');
      showToast('info', 'Code Sent', `If this email has an unconfirmed sign-up, a new code was sent to ${cleanEmail}. Check Spam/Junk too.`);
    } else {
      setErrorMessage(result.error || 'The code could not be resent.');
    }
  };

  // -------------------------------------------------------------
  // STEP 2: Verify 8-Digit Email OTP
  // -------------------------------------------------------------
  const handleOtpChange = (index: number, val: string) => {
    const cleaned = val.replace(/\D/g, '');
    const newDigits = [...otpDigits];

    if (!cleaned) {
      newDigits[index] = '';
      setOtpDigits(newDigits);
      return;
    }

    newDigits[index] = cleaned[cleaned.length - 1];
    setOtpDigits(newDigits);

    if (index < 7) {
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 8);
    if (!pasted) return;

    const newDigits = [...otpDigits];
    for (let i = 0; i < 8; i++) {
      newDigits[i] = pasted[i] || '';
    }
    setOtpDigits(newDigits);

    const nextIndex = Math.min(pasted.length, 7);
    otpInputRefs.current[nextIndex]?.focus();
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const rawDigits = otpDigits.join('');
    const codeToVerify = (rawDigits.length === 6 || rawDigits.length === 8)
      ? rawDigits
      : (otpDigits.slice(0, 6).join('').length === 6 ? otpDigits.slice(0, 6).join('') : rawDigits);

    if (codeToVerify.length !== 6 && codeToVerify.length !== 8) {
      setErrorMessage('Please enter the complete 6-digit or 8-digit verification code.');
      return;
    }

    setIsLoading(true);
    try {
      const result = await verifyRegistrationEmailOtp(email, codeToVerify);

      if (!result.success || !result.data) {
        setErrorMessage(result.error || 'That code is wrong or has expired.');
        setIsLoading(false);
        return;
      }

      setVerifiedSession(result.data);
      showToast('success', 'E-mail confirmed', 'Your e-mail address is confirmed.');

      // Preserve verification state in sessionStorage
      try {
        const stagedRaw = sessionStorage.getItem('maps_staged_reg');
        const staged = stagedRaw ? JSON.parse(stagedRaw) : {};
        sessionStorage.setItem('maps_staged_reg', JSON.stringify({
          ...staged,
          email,
          fullName,
          phone,
          otpVerified: true,
          passwordSet: false,
          onboardingCompleted: false,
        }));
      } catch {}

      // Pre-sync verified user into public.users
      if (result.data.user) {
        syncUserToDatabase(result.data.user, null).catch(err => {
          console.warn('Initial public.users sync notice:', err);
        });
      }

      // Fix 14 T5: the first sign-in on a browser reloads the page once (it clears what another company may have left there).
      // Wait for that here, behind the spinner: it used to come a second later and wipe the password being typed.
      const owner = workspaceOwnerForUser(result.data.user);
      for (let i = 0; i < 40 && getStoredWorkspaceOwner() !== owner; i++) await new Promise(r => setTimeout(r, 150));
      if (isWorkspaceReloading()) return new Promise<void>(() => { /* the page is on its way out; it opens again on the password step */ });

      // ADVANCE TO PASSWORD (DO NOT ELEVATE SESSION TO DASHBOARD YET)
      setCurrentStep('PASSWORD');
    } catch (err: any) {
      setErrorMessage(err?.message || 'The code could not be checked. Try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (!canResend) return;
    setIsLoading(true);
    setErrorMessage(null);

    const result = await resendRegistrationEmailOtp(email);
    setIsLoading(false);

    if (result.success) {
      setCountdown(60);
      setCanResend(false);
      setOtpDigits(Array(8).fill(''));
      showToast('info', 'Code Resent', `We sent a new code to ${email}`);
    } else {
      setErrorMessage(result.error || 'The code could not be sent again.');
    }
  };

  // -------------------------------------------------------------
  // STEP 3: Set Password
  // -------------------------------------------------------------
  const passwordCriteria = [
    { label: 'At least 8 characters', met: password.length >= 8 },
    { label: 'Contains a number', met: /\d/.test(password) },
    { label: 'Contains uppercase letter', met: /[A-Z]/.test(password) },
    { label: 'Passwords match', met: Boolean(password && password === confirmPassword) }
  ];

  const isPasswordValid = passwordCriteria.every(c => c.met);

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!isPasswordValid) {
      setErrorMessage('Your password needs every point in the list.');
      return;
    }

    setIsLoading(true);
    try {
      const result = await setUserPassword(password, { fullName, phone, email });

      if (!result.success) {
        setErrorMessage(result.error || 'Could not update password');
        setIsLoading(false);
        return;
      }

      // Update progress in sessionStorage
      try {
        const stagedRaw = sessionStorage.getItem('maps_staged_reg');
        const staged = stagedRaw ? JSON.parse(stagedRaw) : {};
        sessionStorage.setItem('maps_staged_reg', JSON.stringify({
          ...staged,
          passwordSet: true,
          onboardingCompleted: false,
        }));
      } catch {}

      showToast('success', 'Password Configured', 'Your password is saved.');
      // ADVANCE TO FIRM DETAILS (DO NOT ELEVATE SESSION TO DASHBOARD YET)
      setCurrentStep('FIRM');
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to save password');
    } finally {
      setIsLoading(false);
    }
  };

  // -------------------------------------------------------------
  // STEP 4: Firm & Company Onboarding (MANDATORY GSTIN, LEGAL NAME, PHONE)
  // -------------------------------------------------------------
  const handleAutoExtractPanFromGstin = (gstVal: string) => {
    const clean = gstVal.trim().toUpperCase();
    setGstin(clean);
    if (clean.length >= 12) {
      const extractedPan = clean.substring(2, 12);
      setPan(extractedPan);
      if (!iec) setIec(extractedPan);
    }
  };

  const handleSaveFirmDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    // 1. Mandatory Firm Legal Name
    if (!firmLegalName.trim() || firmLegalName.trim().length < 3) {
      setErrorMessage('Type your company’s legal name.');
      return;
    }

    // 2. Mandatory GSTIN with Checksum Validation
    if (!gstin.trim()) {
      setErrorMessage('Type your company’s GSTIN. It prints on your tax invoices.');
      return;
    }

    const gstCheck = validateGSTIN(gstin);
    if (!gstCheck.isValid) {
      setErrorMessage(`GSTIN Error: ${gstCheck.message}`);
      return;
    }

    // 3. Mandatory PAN Validation
    const panToCheck = pan.trim() || gstin.trim().substring(2, 12);
    const panCheck = validatePAN(panToCheck);
    if (!panCheck.isValid) {
      setErrorMessage(`PAN Error: ${panCheck.message}`);
      return;
    }

    // 4. Mandatory Registered Office Address
    if (!registeredAddress.trim()) {
      setErrorMessage('Type your registered office address. It prints on your bills of lading.');
      return;
    }

    // 5. Mandatory City, State, and PIN Code
    if (!city.trim()) {
      setErrorMessage('Type your city.');
      return;
    }
    if (!state.trim()) {
      setErrorMessage('Type your state.');
      return;
    }
    if (!pincode.trim() || pincode.trim().length !== 6) {
      setErrorMessage('Type a 6-digit PIN code.');
      return;
    }

    // 6. Mandatory Unique Phone Check
    const cleanPhone = firmPhone.trim() || phone.trim();
    const phoneCheck = validatePhoneIN(cleanPhone);
    if (!phoneCheck.isValid) {
      setErrorMessage('Type a valid mobile number.');
      return;
    }

    setIsLoading(true);

    const payload: FirmDetailsPayload = {
      legalName: firmLegalName.trim(),
      tradeName: firmTradeName.trim() || firmLegalName.trim(),
      brandName: firmTradeName.trim() || firmLegalName.trim(),
      gstin: gstin.trim().toUpperCase(),
      pan: panToCheck.toUpperCase(),
      iec: (iec.trim() || panToCheck).toUpperCase(),
      cin: cin.trim().toUpperCase(),
      businessType,
      primaryPort,
      registeredAddress: registeredAddress.trim(),
      city: city.trim(),
      state: state.trim(),
      country: 'India',
      pincode: pincode.trim(),
      phone: phoneCheck.normalized || cleanPhone,
      email: firmEmail.trim().toLowerCase() || email, // Fix 15b A4: emails are kept in lower case
      website: website.trim() || undefined
    };

    try {
      const result = await saveFirmDetails(payload, {
        fullName: fullName.trim() || 'Super Admin',
        phone: payload.phone,
        role: 'super_admin'
      });

      if (!result.success) {
        setErrorMessage(result.error || 'Failed to save company profile.');
        setIsLoading(false);
        return;
      }

      // Fix 14 T5: after a page reload in the middle of the sign-up the session comes from the sign-in service, never made up
      const live = verifiedSession || (await supabase?.auth.getSession())?.data?.session;
      const signedIn = live ? { session: (live as any).session || live, user: (live as any).user } : null;
      if (!signedIn?.user) {
        setErrorMessage('Your company is saved. Your session has ended: sign in with your e-mail and new password.');
        setShowSignInRedirect(true);
        return;
      }

      // Update AppContext firm details
      updateFirmDetails({
        legalName: payload.legalName,
        tradeName: payload.tradeName,
        brandName: payload.brandName,
        gstin: payload.gstin,
        pan: payload.pan,
        cin: payload.cin,
        iec: payload.iec,
        // Fix 14 T5: the city, state and PIN typed here were dropped, so every print showed only the street
        registeredAddress: fullFirmAddress({ address: payload.registeredAddress, city: payload.city, state: payload.state, pincode: payload.pincode }),
        city: payload.city,
        state: payload.state,
        phone: payload.phone,
        email: payload.email,
        website: payload.website,
        bankAccounts: bankName && accountNumber && ifsc ? [
          {
            id: 'bank-user-primary',
            bankName: bankName.trim(),
            accountName: payload.legalName,
            accountNumber: accountNumber.trim(),
            accountType: 'Current Account',
            ifsc: ifsc.trim().toUpperCase(),
            branch: '',
            swift: '',
            upiId: '',
            isPrimary: true,
          }
        ] : []
      }, { system: true }); // Fix 11 G1: the new owner's own sign-up step (their Super Admin login is set just below)

      // Update AppContext user
      updateCurrentUser({
        name: fullName.trim() || 'Super Admin',
        email,
        phone: payload.phone,
        role: 'super_admin',
        title: 'Managing Director / Super Admin',
        department: 'Executive Management',
        onboardingCompleted: true
      }, { system: true });

      // ONLY NOW AT STEP 4: Set active verified session in AppContext!
      setAuthSession(signedIn.session, {
        ...signedIn.user,
        user_metadata: { ...signedIn.user.user_metadata, onboardingCompleted: true, firm: payload }
      });

      // Mark staged registration completed and cleanup
      try {
        sessionStorage.removeItem('maps_staged_reg');
      } catch {}

      showToast('success', 'Company created', `${payload.legalName} is ready to use.`);
      setCurrentStep('SUCCESS');
    } catch (err: any) {
      setErrorMessage(err?.message || 'Your company could not be saved. Try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleLaunchDashboard = () => {
    setActiveView('dashboard');
  };

  return (
    <div className="min-h-screen bg-[#070E1A] text-[#F4EFE6] flex flex-col justify-between selection:bg-[#E88B2A]/30 relative overflow-hidden">
      {/* Background ambient lighting */}
      <div className="absolute -top-40 right-10 w-96 h-96 bg-[#E88B2A]/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-20 -left-20 w-96 h-96 bg-sky-600/10 rounded-full blur-3xl pointer-events-none" />

      {/* Top Header */}
      <header className="px-6 py-5 flex items-center justify-between border-b border-[#15233C]/80 bg-[#0A1628]/80 backdrop-blur-md relative z-10">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-[#E88B2A] to-[#FFB356] flex items-center justify-center font-black text-slate-950 shadow-md shadow-[#E88B2A]/20">
            <Ship className="w-5 h-5 text-slate-950" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-display font-black text-base tracking-tight text-[#F4EFE6]">
                MAPS NVOCC PRO
              </span>
              <span className="px-1.5 py-0.2 rounded text-[10px] font-mono font-bold bg-[#E88B2A]/20 text-[#E88B2A] border border-[#E88B2A]/30">
                NEW COMPANY
              </span>
            </div>
            <p className="text-[11px] text-[#A8A299]">Create your company</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs text-[#A8A299] hidden sm:inline">Already registered?</span>
          <button
            onClick={handleGoToLogin}
            className="flex items-center gap-1.5 text-xs font-semibold text-[#F4EFE6] hover:text-[#E88B2A] px-3.5 py-1.5 rounded-lg bg-[#16263F] border border-[#263D64] hover:bg-[#1D3251] transition-all cursor-pointer"
          >
            <span>Sign In</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6 relative z-10 py-8">
        <div className="w-full max-w-2xl bg-[#0D1A2E]/90 border border-[#1E3355] rounded-3xl shadow-2xl p-6 sm:p-10 backdrop-blur-xl">

          {/* Stepper Progress Bar */}
          {currentStep !== 'SUCCESS' && (
            <div className="mb-8">
              <div className="flex items-center justify-between text-xs font-medium text-[#A8A299] mb-2 px-1">
                <span className={currentStep === 'CONTACT' ? 'text-[#E88B2A] font-bold' : ''}>
                  1. Contact
                </span>
                <span className={currentStep === 'OTP' ? 'text-[#E88B2A] font-bold' : ''}>
                  2. E-mail code
                </span>
                <span className={currentStep === 'PASSWORD' ? 'text-[#E88B2A] font-bold' : ''}>
                  3. Password
                </span>
                <span className={currentStep === 'FIRM' ? 'text-[#E88B2A] font-bold' : ''}>
                  4. GST & Firm Details
                </span>
              </div>
              <div className="w-full h-1.5 bg-[#16263F] rounded-full overflow-hidden flex">
                <div
                  className={`h-full bg-gradient-to-r from-[#E88B2A] to-[#FFB356] transition-all duration-300 ${
                    currentStep === 'CONTACT'
                      ? 'w-1/4'
                      : currentStep === 'OTP'
                      ? 'w-2/4'
                      : currentStep === 'PASSWORD'
                      ? 'w-3/4'
                      : 'w-full'
                  }`}
                />
              </div>
            </div>
          )}

          {/* Global Error Banner */}
          {errorMessage && (
            <div role="alert" className="mb-6 p-3.5 rounded-xl bg-red-950/50 border border-red-800/80 text-red-200 text-xs flex items-start gap-2.5 animate-in fade-in">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <div className="flex-1">
                <span className="font-semibold block">Please check</span>
                <span className="text-red-300/90">{errorMessage}</span>
                {showSignInRedirect && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleGoToLogin}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#E88B2A] text-slate-950 hover:bg-[#FF9A3C] transition-colors cursor-pointer"
                    >
                      <span>Sign In to Existing Account</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={handleResendForExistingSignup}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#16263F] border border-[#263D64] text-[#F4EFE6] hover:border-[#E88B2A] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Resend verification code</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ------------------------------------------------------------- */}
          {/* STEP 1: CONTACT DETAILS & REQUEST EMAIL OTP */}
          {/* ------------------------------------------------------------- */}
          {currentStep === 'CONTACT' && (
            <div className="animate-in fade-in duration-200">
              <div className="text-center mb-6">
                <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-[#16263F] border border-[#253D64] mb-3 text-[#E88B2A]">
                  <Mail className="w-6 h-6" />
                </div>
                <h2 className="text-2xl font-bold font-display text-[#F4EFE6]">
                  Register Your NVOCC Firm
                </h2>
                <p className="text-xs text-[#A8A299] mt-1 max-w-md mx-auto">
                  We send a code to your e-mail to confirm it.
                </p>
              </div>

              <form onSubmit={handleRequestOtp} className="space-y-4">
                {/* Mandatory Official Email (Receives 8-Digit OTP) */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-semibold text-[#E88B2A] flex items-center gap-1">
                      <Mail className="w-3.5 h-3.5" />
                      <span>Company e-mail *</span>
                    </label>
                  </div>
                  <div className="relative">
                    <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#E88B2A]" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                      placeholder="director@yourfreightfirm.com"
                      className="w-full bg-[#081220] border-2 border-[#E88B2A]/40 focus:border-[#E88B2A] rounded-xl pl-10 pr-3 py-2.5 text-xs text-[#F4EFE6] placeholder-[#556379] focus:outline-hidden"
                    />
                  </div>
                  <span className="text-[11px] text-[#A8A299] mt-1 block">
                    The code is sent to this address.
                  </span>
                </div>

                {/* Mandatory Mobile Phone Number (Compulsory for unique user identification) */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-[#C5BFA9] flex items-center gap-1">
                      <Phone className="w-3.5 h-3.5 text-[#E88B2A]" />
                      <span>Mobile number *</span>
                    </label>
                    <span className="text-[10px] font-mono text-emerald-400">Required</span>
                  </div>
                  <div className="relative">
                    <Smartphone className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6E6A64]" />
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={e => setPhone(e.target.value)}
                      placeholder="+91 10-digit mobile"
                      className="w-full bg-[#081220] border border-[#21375B] focus:border-[#E88B2A] rounded-xl pl-10 pr-3 py-2.5 text-xs text-[#F4EFE6] font-mono placeholder-[#556379] focus:outline-hidden"
                    />
                  </div>
                  <span className="text-[11px] text-[#A8A299] mt-1 block">
                    Format: +91 followed by 10 digits. One number per login.
                  </span>
                </div>

                {/* Mandatory Full Legal Name */}
                <div>
                  <label className="block text-xs font-medium text-[#C5BFA9] mb-1.5">
                    Full Legal Name of Company Owner *
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6E6A64]" />
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={e => setFullName(e.target.value)}
                      placeholder="e.g. Owner Full Legal Name"
                      className="w-full bg-[#081220] border border-[#21375B] focus:border-[#E88B2A] rounded-xl pl-10 pr-3 py-2.5 text-xs text-[#F4EFE6] placeholder-[#556379] focus:outline-hidden"
                    />
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full py-3.5 px-4 rounded-xl font-bold text-xs bg-gradient-to-r from-[#E88B2A] to-[#D47B1C] hover:from-[#FF9A3C] hover:to-[#E88B2A] text-slate-950 flex items-center justify-center gap-2 transition-all shadow-lg shadow-[#E88B2A]/20 cursor-pointer disabled:opacity-50"
                  >
                    {isLoading ? (
                      <>
                        <div className="w-4 h-4 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
                        <span>Sending the code...</span>
                      </>
                    ) : (
                      <>
                        <Mail className="w-4 h-4" />
                        <span>Send the code to my e-mail</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* ------------------------------------------------------------- */}
          {/* STEP 2: 8-DIGIT EMAIL OTP VERIFICATION */}
          {/* ------------------------------------------------------------- */}
          {currentStep === 'OTP' && (
            <div className="animate-in fade-in duration-200">
              <div className="text-center mb-6">
                <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-[#16263F] border border-[#253D64] mb-3 text-[#E88B2A]">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <h2 className="text-2xl font-bold font-display text-[#F4EFE6]">
                  Verify Email Address
                </h2>
                <p className="text-xs text-[#A8A299] mt-1">
                  We sent a code to: <strong className="text-amber-400 font-mono">{email}</strong>
                </p>
                <div className="flex items-center justify-center gap-2 mt-1">
                  <span className="text-[11px] text-[#A8A299]">
                    Mobile: <strong className="text-[#F4EFE6] font-mono">{phone}</strong>
                  </span>
                  <span className="text-[11px] text-[#6E6A64]">•</span>
                  <button
                    type="button"
                    onClick={() => setCurrentStep('CONTACT')}
                    className="text-[11px] text-[#A8A299] hover:text-[#E88B2A] underline cursor-pointer"
                  >
                    Change details
                  </button>
                </div>
              </div>

              <form onSubmit={handleVerifyOtp} className="space-y-6">
                {/* 8 Digit Inputs (4 - 4 split) */}
                <div className="flex flex-col items-center">
                  <div className="flex items-center justify-center gap-1.5 sm:gap-2.5">
                    {/* First 4 digits */}
                    {otpDigits.slice(0, 4).map((digit, idx) => (
                      <input
                        key={idx}
                        ref={el => {
                          otpInputRefs.current[idx] = el;
                        }}
                        type="text"
                        inputMode="numeric"
                        maxLength={1}
                        value={digit}
                        onChange={e => handleOtpChange(idx, e.target.value)}
                        onKeyDown={e => handleOtpKeyDown(idx, e)}
                        onPaste={handleOtpPaste}
                        className="w-9 h-12 sm:w-12 sm:h-14 text-center text-lg sm:text-xl font-mono font-bold bg-[#081220] border-2 border-[#21375B] focus:border-[#E88B2A] rounded-xl text-[#F4EFE6] focus:outline-hidden transition-all shadow-inner"
                      />
                    ))}

                    <span className="text-xl font-bold text-[#6E6A64] px-1">-</span>

                    {/* Second 4 digits */}
                    {otpDigits.slice(4, 8).map((digit, idx) => {
                      const actualIdx = idx + 4;
                      return (
                        <input
                          key={actualIdx}
                          ref={el => {
                            otpInputRefs.current[actualIdx] = el;
                          }}
                          type="text"
                          inputMode="numeric"
                          maxLength={1}
                          value={digit}
                          onChange={e => handleOtpChange(actualIdx, e.target.value)}
                          onKeyDown={e => handleOtpKeyDown(actualIdx, e)}
                          onPaste={handleOtpPaste}
                          className="w-9 h-12 sm:w-12 sm:h-14 text-center text-lg sm:text-xl font-mono font-bold bg-[#081220] border-2 border-[#21375B] focus:border-[#E88B2A] rounded-xl text-[#F4EFE6] focus:outline-hidden transition-all shadow-inner"
                        />
                      );
                    })}
                  </div>
                  <span className="text-[11px] text-[#A8A299] mt-3">
                    Tip: you can paste the whole code. Also check your Spam / Junk folder.
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs text-[#A8A299] px-2">
                  <div className="flex items-center gap-1.5">
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>
                      {countdown > 0 ? (
                        <span>Resend code in <strong className="text-[#F4EFE6]">{countdown}s</strong></span>
                      ) : (
                        <button
                          type="button"
                          disabled={isLoading}
                          onClick={handleResendOtp}
                          className="text-[#E88B2A] font-bold hover:underline cursor-pointer disabled:opacity-50"
                        >
                          Send the code again
                        </button>
                      )}
                    </span>
                  </div>

                  <span className="text-[11px] text-emerald-400 font-mono">
                    E-mail check
                  </span>
                </div>

                <div className="flex items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setCurrentStep('CONTACT')}
                    className="px-4 py-3 rounded-xl border border-[#21375B] text-xs font-semibold hover:bg-[#16263F] text-[#A8A299] cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>

                  <button
                    type="submit"
                    disabled={isLoading || (otpDigits.join('').length !== 6 && otpDigits.join('').length !== 8)}
                    className="flex-1 py-3 px-4 rounded-xl font-bold text-xs bg-gradient-to-r from-[#E88B2A] to-[#D47B1C] hover:from-[#FF9A3C] hover:to-[#E88B2A] text-slate-950 flex items-center justify-center gap-2 transition-all shadow-lg shadow-[#E88B2A]/20 cursor-pointer disabled:opacity-50"
                  >
                    {isLoading ? (
                      <>
                        <div className="w-4 h-4 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
                        <span>Checking the code...</span>
                      </>
                    ) : (
                      <>
                        <span>Confirm the code</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* ------------------------------------------------------------- */}
          {/* STEP 3: SET PASSWORD */}
          {/* ------------------------------------------------------------- */}
          {currentStep === 'PASSWORD' && (
            <div className="animate-in fade-in duration-200">
              <div className="text-center mb-6">
                <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-[#16263F] border border-[#253D64] mb-3 text-[#E88B2A]">
                  <Lock className="w-6 h-6" />
                </div>
                <h2 className="text-2xl font-bold font-display text-[#F4EFE6]">
                  Set Master Password
                </h2>
                <p className="text-xs text-[#A8A299] mt-1">
                  Choose the password you will sign in with.
                </p>
              </div>

              <form onSubmit={handleSavePassword} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#C5BFA9] mb-1.5">
                    Account Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6E6A64]" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      placeholder="Enter strong password"
                      className="w-full bg-[#081220] border border-[#21375B] focus:border-[#E88B2A] rounded-xl pl-10 pr-10 py-2.5 text-xs text-[#F4EFE6] placeholder-[#556379] focus:outline-hidden"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(prev => !prev)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6E6A64] hover:text-[#A8A299] p-1 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#C5BFA9] mb-1.5">
                    Confirm Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6E6A64]" />
                    <input
                      type={showConfirmPassword ? 'text' : 'password'}
                      required
                      value={confirmPassword}
                      onChange={e => setConfirmPassword(e.target.value)}
                      placeholder="Repeat password"
                      className="w-full bg-[#081220] border border-[#21375B] focus:border-[#E88B2A] rounded-xl pl-10 pr-10 py-2.5 text-xs text-[#F4EFE6] placeholder-[#556379] focus:outline-hidden"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(prev => !prev)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6E6A64] hover:text-[#A8A299] p-1 cursor-pointer"
                    >
                      {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {/* Password Criteria Checklist */}
                <div className="grid grid-cols-2 gap-2 p-3 bg-[#081220] rounded-xl border border-[#16263F] text-xs">
                  {passwordCriteria.map((crit, idx) => (
                    <div key={idx} className="flex items-center gap-1.5">
                      <div
                        className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] ${
                          crit.met ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-800 text-slate-500'
                        }`}
                      >
                        <Check className="w-2.5 h-2.5" />
                      </div>
                      <span className={crit.met ? 'text-[#F4EFE6]' : 'text-[#6E6A64]'}>
                        {crit.label}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={isLoading || !isPasswordValid}
                    className="w-full py-3 px-4 rounded-xl font-bold text-xs bg-gradient-to-r from-[#E88B2A] to-[#D47B1C] hover:from-[#FF9A3C] hover:to-[#E88B2A] text-slate-950 flex items-center justify-center gap-2 transition-all shadow-lg shadow-[#E88B2A]/20 cursor-pointer disabled:opacity-50"
                  >
                    {isLoading ? (
                      <>
                        <div className="w-4 h-4 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
                        <span>Saving Password...</span>
                      </>
                    ) : (
                      <>
                        <span>Save password and continue</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* ------------------------------------------------------------- */}
          {/* STEP 4: FIRM & COMPANY ONBOARDING (MANDATORY GSTIN, LEGAL NAME, PHONE) */}
          {/* ------------------------------------------------------------- */}
          {currentStep === 'FIRM' && (
            <div className="animate-in fade-in duration-200">
              <div className="text-center mb-6">
                <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-[#16263F] border border-[#253D64] mb-3 text-[#E88B2A]">
                  <Building2 className="w-6 h-6" />
                </div>
                <h2 className="text-2xl font-bold font-display text-[#F4EFE6]">
                  Your company
                </h2>
                <p className="text-xs text-[#A8A299] mt-1">
                  These details print on your bills of lading and tax invoices.
                </p>
              </div>

              <form onSubmit={handleSaveFirmDetails} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#E88B2A] mb-1">
                      Company legal name *
                    </label>
                    <input
                      type="text"
                      required
                      value={firmLegalName}
                      onChange={e => setFirmLegalName(e.target.value)}
                      placeholder="e.g. Gandhidham Ocean Liners Pvt Ltd"
                      className="w-full bg-[#081220] border-2 border-[#E88B2A]/40 focus:border-[#E88B2A] rounded-xl px-3 py-2 text-xs text-[#F4EFE6] focus:outline-hidden"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#C5BFA9] mb-1">
                      Brand / Trade Name
                    </label>
                    <input
                      type="text"
                      value={firmTradeName}
                      onChange={e => setFirmTradeName(e.target.value)}
                      placeholder="e.g. GOL Lines"
                      className="w-full bg-[#081220] border border-[#21375B] focus:border-[#E88B2A] rounded-xl px-3 py-2 text-xs text-[#F4EFE6] focus:outline-hidden"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-medium text-[#C5BFA9] mb-1">
                      Type of business
                    </label>
                    <select
                      value={businessType}
                      onChange={e => setBusinessType(e.target.value as any)}
                      className="w-full bg-[#081220] border border-[#21375B] focus:border-[#E88B2A] rounded-xl px-3 py-2 text-xs text-[#F4EFE6] focus:outline-hidden"
                    >
                      <option value="nvocc">NVOCC Operator (Carrier / Issuer of BL)</option>
                      <option value="freight_forwarder">International Freight Forwarder</option>
                      <option value="cha">Customs House Agent (CHA / Broker)</option>
                      <option value="liner_agent">Mainline Vessel / Liner Agent</option>
                      <option value="shipper_exporter">Commercial Exporter / Shipper</option>
                      <option value="transporter">Fleet / Drayage Transporter</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#C5BFA9] mb-1">
                      Main port
                    </label>
                    <select
                      value={primaryPort}
                      onChange={e => setPrimaryPort(e.target.value)}
                      className="w-full bg-[#081220] border border-[#21375B] focus:border-[#E88B2A] rounded-xl px-3 py-2 text-xs text-[#F4EFE6] focus:outline-hidden"
                    >
                      <option value="">Select your main port…</option>
                      <option value="INMUN">Mundra Port (INMUN) - Gujarat</option>
                      <option value="INIXY">Kandla / Deendayal Port (INIXY)</option>
                      <option value="INNSA">Nhava Sheva / JNPA (INNSA) - Mumbai</option>
                      <option value="INMAA">Chennai Port (INMAA) - Tamil Nadu</option>
                      <option value="INCCU">Kolkata / Haldia (INCCU) - West Bengal</option>
                      <option value="AEJEA">Jebel Ali Port (AEJEA) - UAE Hub</option>
                    </select>
                  </div>
                </div>

                {/* Statutory Identifiers (GSTIN IS MANDATORY) */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#E88B2A] mb-1">
                      GSTIN (15 characters) *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={15}
                      value={gstin}
                      onChange={e => handleAutoExtractPanFromGstin(e.target.value)}
                      placeholder="e.g. 24AARCM6698J1ZK"
                      className="w-full uppercase font-mono bg-[#081220] border-2 border-[#E88B2A]/40 focus:border-[#E88B2A] rounded-xl px-3 py-2 text-xs text-[#F4EFE6] focus:outline-hidden"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#C5BFA9] mb-1">
                      PAN (10 Chars) *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={10}
                      value={pan}
                      onChange={e => setPan(e.target.value.toUpperCase())}
                      placeholder="e.g. AARCM6698J"
                      className="w-full uppercase font-mono bg-[#081220] border border-[#21375B] focus:border-[#E88B2A] rounded-xl px-3 py-2 text-xs text-[#F4EFE6] focus:outline-hidden"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#C5BFA9] mb-1">
                      IEC Code (DGFT)
                    </label>
                    <input
                      type="text"
                      maxLength={10}
                      value={iec}
                      onChange={e => setIec(e.target.value.toUpperCase())}
                      placeholder="e.g. AARCM6698J"
                      className="w-full uppercase font-mono bg-[#081220] border border-[#21375B] focus:border-[#E88B2A] rounded-xl px-3 py-2 text-xs text-[#F4EFE6] focus:outline-hidden"
                    />
                  </div>
                </div>

                {/* Firm Contact (Phone is compulsory unique number) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#E88B2A] mb-1">
                      Company mobile number *
                    </label>
                    <input
                      type="tel"
                      required
                      value={firmPhone}
                      onChange={e => {
                        // Keep only digits, +, and spaces
                        const val = e.target.value.replace(/[^0-9+\s]/g, '');
                        setFirmPhone(val);
                      }}
                      placeholder="+91 10-digit mobile"
                      className="w-full bg-[#081220] border-2 border-[#E88B2A]/40 focus:border-[#E88B2A] rounded-xl px-3 py-2 text-xs text-[#F4EFE6] font-mono focus:outline-hidden"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#C5BFA9] mb-1">
                      Firm Official Email
                    </label>
                    <input
                      type="email"
                      value={firmEmail}
                      onChange={e => setFirmEmail(e.target.value)}
                      placeholder="e.g. ops@firm.com"
                      className="w-full bg-[#081220] border border-[#21375B] focus:border-[#E88B2A] rounded-xl px-3 py-2 text-xs text-[#F4EFE6] focus:outline-hidden"
                    />
                  </div>
                </div>

                {/* Address & City */}
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-[#C5BFA9] mb-1">
                      Registered Office Address *
                    </label>
                    <input
                      type="text"
                      required
                      value={registeredAddress}
                      onChange={e => setRegisteredAddress(e.target.value)}
                      placeholder="e.g. Suite 402, Harbor Business Center, Port Zone"
                      className="w-full bg-[#081220] border border-[#21375B] focus:border-[#E88B2A] rounded-xl px-3 py-2 text-xs text-[#F4EFE6] focus:outline-hidden"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#C5BFA9] mb-1">City *</label>
                      <input
                        type="text"
                        required
                        value={city}
                        onChange={e => {
                          // Allow letters and spaces only
                          const val = e.target.value.replace(/[^a-zA-Z\s]/g, '');
                          setCity(val);
                        }}
                        placeholder="e.g. Gandhidham"
                        className="w-full bg-[#081220] border border-[#21375B] focus:border-[#E88B2A] rounded-xl px-3 py-2 text-xs text-[#F4EFE6] focus:outline-hidden"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#C5BFA9] mb-1">State *</label>
                      <input
                        type="text"
                        required
                        value={state}
                        onChange={e => setState(e.target.value)}
                        placeholder="e.g. Gujarat"
                        className="w-full bg-[#081220] border border-[#21375B] focus:border-[#E88B2A] rounded-xl px-3 py-2 text-xs text-[#F4EFE6] focus:outline-hidden"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#C5BFA9] mb-1">PIN Code *</label>
                      <input
                        type="text"
                        required
                        maxLength={6}
                        value={pincode}
                        onChange={e => setPincode(e.target.value)}
                        placeholder="e.g. 370201"
                        className="w-full bg-[#081220] border border-[#21375B] focus:border-[#E88B2A] rounded-xl px-3 py-2 text-xs text-[#F4EFE6] focus:outline-hidden"
                      />
                    </div>
                  </div>
                </div>

                {/* Primary Banking Account */}
                <div className="pt-2 border-t border-[#16263F]">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#E88B2A] block mb-2">
                    Primary Banking Account (For HBL & Invoices)
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] text-[#A8A299] mb-1">Bank Name</label>
                      <input
                        type="text"
                        value={bankName}
                        onChange={e => setBankName(e.target.value)}
                        placeholder="e.g. HDFC Bank Ltd"
                        className="w-full bg-[#081220] border border-[#21375B] focus:border-[#E88B2A] rounded-xl px-3 py-1.5 text-xs text-[#F4EFE6] focus:outline-hidden"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#A8A299] mb-1">Account Number</label>
                      <input
                        type="text"
                        value={accountNumber}
                        onChange={e => setAccountNumber(e.target.value)}
                        placeholder="e.g. 50200012345678"
                        className="w-full font-mono bg-[#081220] border border-[#21375B] focus:border-[#E88B2A] rounded-xl px-3 py-1.5 text-xs text-[#F4EFE6] focus:outline-hidden"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#A8A299] mb-1">IFSC Code</label>
                      <input
                        type="text"
                        maxLength={11}
                        value={ifsc}
                        onChange={e => setIfsc(e.target.value.toUpperCase())}
                        placeholder="e.g. HDFC0001234"
                        className="w-full font-mono uppercase bg-[#081220] border border-[#21375B] focus:border-[#E88B2A] rounded-xl px-3 py-1.5 text-xs text-[#F4EFE6] focus:outline-hidden"
                      />
                    </div>
                  </div>
                </div>

                <div className="pt-3">
                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full py-3.5 px-4 rounded-xl font-bold text-xs bg-gradient-to-r from-[#E88B2A] to-[#D47B1C] hover:from-[#FF9A3C] hover:to-[#E88B2A] text-slate-950 flex items-center justify-center gap-2 transition-all shadow-xl shadow-[#E88B2A]/25 cursor-pointer disabled:opacity-50"
                  >
                    {isLoading ? (
                      <>
                        <div className="w-4 h-4 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
                        <span>Saving your company...</span>
                      </>
                    ) : (
                      <span>Create my company</span>
                    )}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* ------------------------------------------------------------- */}
          {/* STEP 5: SUCCESS CELEBRATION */}
          {/* ------------------------------------------------------------- */}
          {currentStep === 'SUCCESS' && (
            <div className="text-center py-6 animate-in zoom-in-95 duration-200 space-y-6">
              <div className="w-20 h-20 rounded-3xl bg-gradient-to-tr from-emerald-500 to-teal-400 flex items-center justify-center text-slate-950 mx-auto shadow-2xl shadow-emerald-500/30">
                <CheckCircle className="w-10 h-10" />
              </div>

              <div>
                <span className="px-3 py-1 rounded-full text-xs font-mono font-bold bg-emerald-950 text-emerald-400 border border-emerald-800">
                  YOUR COMPANY IS READY
                </span>
                <h2 className="text-3xl font-black font-display text-[#F4EFE6] mt-3">
                  Welcome aboard, {fullName || 'Owner'}!
                </h2>
                <p className="text-sm text-[#A8A299] mt-2 max-w-md mx-auto">
                  <strong className="text-white">{firmLegalName || 'Your Firm'}</strong> is ready. You are its Super Admin.
                </p>
              </div>

              {/* Firm Summary Card */}
              <div className="p-4 bg-[#081220] border border-[#21375B] rounded-2xl text-left max-w-md mx-auto space-y-2 text-xs">
                <div className="flex justify-between border-b border-[#16263F] pb-2">
                  <span className="text-[#A8A299]">Account Access:</span>
                  <span className="font-bold text-[#E88B2A]">Shipping Company Owner</span>
                </div>
                <div className="flex justify-between border-b border-[#16263F] pb-2">
                  <span className="text-[#A8A299]">Registered Email:</span>
                  <span className="font-mono text-[#F4EFE6]">{email}</span>
                </div>
                <div className="flex justify-between border-b border-[#16263F] pb-2">
                  <span className="text-[#A8A299]">Unique Mobile:</span>
                  <span className="font-mono text-[#F4EFE6]">{phone}</span>
                </div>
                <div className="flex justify-between border-b border-[#16263F] pb-2">
                  <span className="text-[#A8A299]">GSTIN / State:</span>
                  <span className="font-mono text-[#F4EFE6]">{gstin} ({state})</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#A8A299]">Main port:</span>
                  <span className="font-bold text-sky-400">{primaryPort}</span>
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleLaunchDashboard}
                  className="w-full max-w-md mx-auto py-3.5 px-6 rounded-xl font-bold text-sm bg-gradient-to-r from-[#E88B2A] to-[#D47B1C] hover:from-[#FF9A3C] hover:to-[#E88B2A] text-slate-950 flex items-center justify-center gap-2 transition-all shadow-xl shadow-[#E88B2A]/25 cursor-pointer"
                >
                  <span>Open the dashboard</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

        </div>
      </main>

      {/* Footer */}
      <footer className="px-6 py-4 border-t border-[#15233C]/80 text-center text-xs text-[#6E6A64]">
        <span>Your data is sent over an encrypted (HTTPS) connection</span>
      </footer>
    </div>
  );
};
