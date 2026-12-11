import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Crown,
  Edit3,
  Link2,
  LogIn,
  MapPin,
  PackagePlus,
  Store,
} from 'lucide-react';
import {
  SellerProfile,
  SellerQuestionnaireModal,
  getLocalSellerProfile,
} from './SellerQuestionnaireModal.tsx';
import { db, doc, getDoc } from '../lib/sanctuaryStore.ts';
import { auth } from '../lib/sanctuaryAuth.ts';

interface SellerOnboardingPageProps {
  currentUser: any;
  isPremium: boolean;
  isAdmin?: boolean;
}

export default function SellerOnboardingPage({
  currentUser,
  isPremium,
  isAdmin = false,
}: SellerOnboardingPageProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const wantsCreateAfterSave = new URLSearchParams(location.search).get('next') === 'create';

  const uid: string | undefined = auth.currentUser?.uid || currentUser?.uid;
  const isEligibleSeller = Boolean(isPremium || isAdmin);

  const [existingProfile, setExistingProfile] = useState<SellerProfile | null>(() =>
    getLocalSellerProfile(uid)
  );
  const [isLoadingProfile, setIsLoadingProfile] = useState<boolean>(Boolean(uid));
  const [savedProfile, setSavedProfile] = useState<SellerProfile | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (!uid) {
      setExistingProfile(null);
      setIsLoadingProfile(false);
      return;
    }

    const local = getLocalSellerProfile(uid);
    if (local) {
      setExistingProfile(local);
    }

    if (
      !auth.currentUser ||
      uid.startsWith('local_') ||
      uid.startsWith('rest_') ||
      uid.startsWith('guest_')
    ) {
      setIsLoadingProfile(false);
      return;
    }

    let cancelled = false;
    setIsLoadingProfile(!local);

    getDoc(doc(db, 'seller_profiles', auth.currentUser.uid))
      .then((snap) => {
        if (cancelled) return;
        if (snap.exists()) {
          const data = snap.data() as Partial<SellerProfile> & { updatedAt?: any };
          const normalized: SellerProfile = {
            userId: data.userId || snap.id,
            sellerId: snap.id,
            sellerName: data.sellerName || currentUser?.displayName || 'Verified Seller',
            storeName: data.storeName || '',
            primaryAisle: data.primaryAisle || 'Worship & Prayer',
            whatsappNumber: data.whatsappNumber || '',
            howOrdersMade: data.howOrdersMade || '',
            confirmationSla: data.confirmationSla || 'Within 2 hours',
            prepTime: data.prepTime || 'Same day / Within 24 hours',
            localDeliveryTime: data.localDeliveryTime || '1–2 business days',
            intlDeliveryTime: data.intlDeliveryTime || '4–7 business days',
            worldwideShipping: Boolean(data.worldwideShipping),
            countriesServed: Array.isArray(data.countriesServed) ? data.countriesServed : [],
            dispatchCity: data.dispatchCity || '',
            dispatchCountry: data.dispatchCountry || '',
            partners: data.partners || '',
            deliveryMethods: Array.isArray(data.deliveryMethods) ? data.deliveryMethods : [],
            packagingPolicy:
              data.packagingPolicy ||
              'Sealed halal-compliant protective packaging with order invoice & tracking code.',
            returnPolicy:
              data.returnPolicy ||
              '7-day unopened return or replacement for damaged parcels.',
            verifiedPremium: Boolean(isEligibleSeller),
            completedAt: data.completedAt || new Date().toISOString(),
            updatedAt:
              typeof data.updatedAt === 'string'
                ? data.updatedAt
                : new Date().toISOString(),
          };
          setExistingProfile(normalized);
          try {
            localStorage.setItem(`sanctuary_seller_profile_${uid}`, JSON.stringify(normalized));
          } catch {}
        }
      })
      .catch((err) => {
        console.warn('Could not load existing seller profile:', err);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingProfile(false);
      });

    return () => {
      cancelled = true;
    };
  }, [uid, currentUser?.displayName, isEligibleSeller]);

  const handleCopyShareLink = async () => {
    const url = `${window.location.origin}/seller-onboarding`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const input = document.createElement('input');
        input.value = url;
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
      }
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setCopiedLink(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-slate-950 text-white">
      {/* Slim Sticky Top Bar */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-slate-950/90 backdrop-blur-xl">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate('/market')}
            className="inline-flex items-center gap-2 min-h-[40px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/12 border border-white/10 text-slate-200 text-sm font-semibold transition-colors cursor-pointer"
          >
            <ArrowLeft size={16} />
            <span>Back to Market</span>
          </button>

          <span className="hidden sm:inline text-sm font-semibold text-slate-300">
            Seller Onboarding
          </span>

          <button
            type="button"
            onClick={handleCopyShareLink}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/12 border border-white/10 text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
          >
            {copiedLink ? <Check size={15} className="text-emerald-400" /> : <Link2 size={15} />}
            <span>{copiedLink ? 'Link copied' : 'Copy link'}</span>
          </button>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-6">
        {/* Page Heading */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-400/15 border border-amber-400/30 text-amber-300 flex items-center justify-center shrink-0">
              <Store size={21} />
            </div>
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                {savedProfile
                  ? 'Storefront ready'
                  : existingProfile
                    ? 'Manage your seller profile'
                    : 'Become a verified seller'}
              </h1>
              <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
                Store identity · Order steps · Regions served · Fulfillment
              </p>
            </div>
          </div>
        </div>

        {/* Signed-out gate */}
        {!currentUser?.uid ? (
          <div className="rounded-2xl bg-slate-900/75 border border-white/10 p-6 sm:p-10 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-400/15 border border-amber-400/30 text-amber-300 flex items-center justify-center mx-auto">
              <LogIn size={22} />
            </div>
            <div className="space-y-1.5 max-w-md mx-auto">
              <h2 className="text-lg font-bold text-white">Sign in to register your store</h2>
              <p className="text-sm text-slate-400">
                Sign in to your account first, then return to this page to save your storefront and fulfillment details.
              </p>
            </div>
            <div className="pt-2 flex justify-center">
              <button
                type="button"
                onClick={() => navigate('/home')}
                className="min-h-[44px] px-6 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 font-bold text-sm hover:brightness-105 transition-all cursor-pointer"
              >
                Go to sign in
              </button>
            </div>
          </div>
        ) : savedProfile ? (
          /* Saved Confirmation Summary */
          <div className="rounded-2xl bg-slate-900/75 border border-emerald-500/30 p-6 sm:p-8 space-y-6">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
                <CheckCircle2 size={22} />
              </div>
              <div className="space-y-1">
                <h2 className="text-xl font-bold text-white">{savedProfile.storeName}</h2>
                <p className="text-sm text-emerald-300">
                  Your storefront and fulfillment details have been saved.
                </p>
              </div>
            </div>

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-white/10 text-sm">
              <div>
                <dt className="text-xs text-slate-400">Primary aisle</dt>
                <dd className="font-semibold text-white mt-0.5">{savedProfile.primaryAisle}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-400">Dispatch hub</dt>
                <dd className="font-semibold text-white mt-0.5 flex items-center gap-1.5">
                  <MapPin size={14} className="text-amber-400 shrink-0" />
                  <span>
                    {savedProfile.dispatchCity}, {savedProfile.dispatchCountry}
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-400">Regions served</dt>
                <dd className="font-semibold text-white mt-0.5">
                  {savedProfile.worldwideShipping
                    ? 'Worldwide shipping'
                    : `${savedProfile.countriesServed.length} ${
                        savedProfile.countriesServed.length === 1 ? 'country' : 'countries'
                      }`}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-400">Order confirmation · Prep</dt>
                <dd className="font-semibold text-white mt-0.5">
                  {savedProfile.confirmationSla} · {savedProfile.prepTime}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-400">Direct store contact</dt>
                <dd className="font-semibold text-white font-mono mt-0.5">
                  {savedProfile.whatsappNumber}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-400">Fulfillment methods</dt>
                <dd className="font-semibold text-white mt-0.5">
                  {savedProfile.deliveryMethods.length} selected
                </dd>
              </div>
            </dl>

            <div className="pt-4 border-t border-white/10 flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={() => navigate('/market?openCreate=1')}
                className="flex-1 min-h-[46px] px-5 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 font-bold text-sm hover:brightness-105 transition-all cursor-pointer inline-flex items-center justify-center gap-2"
              >
                <PackagePlus size={17} />
                <span>
                  {wantsCreateAfterSave
                    ? 'Continue to post product'
                    : 'Go to Market & post product'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setSavedProfile(null)}
                className="min-h-[46px] px-4 rounded-xl bg-white/[0.06] hover:bg-white/12 border border-white/10 text-slate-200 font-semibold text-sm transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
              >
                <Edit3 size={15} />
                <span>Edit profile</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {!isEligibleSeller && (
              <div className="rounded-2xl bg-amber-500/10 border border-amber-400/35 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <Crown size={19} className="text-amber-300 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="text-sm font-bold text-white">Premium membership required</p>
                    <p className="text-xs sm:text-sm text-amber-100/80">
                      An active Sanctuary Pass is needed to submit your verified seller profile and list products in the Market.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/premium')}
                  className="min-h-[42px] px-4 rounded-xl bg-amber-400 text-slate-950 font-bold text-xs sm:text-sm hover:brightness-105 transition-all cursor-pointer shrink-0"
                >
                  View Sanctuary Pass
                </button>
              </div>
            )}

            {isLoadingProfile ? (
              <div className="rounded-2xl bg-slate-900/75 border border-white/10 py-16 flex flex-col items-center justify-center gap-3">
                <div className="w-9 h-9 border-3 border-amber-400/20 border-t-amber-400 rounded-full animate-spin" />
                <p className="text-sm text-slate-400">Loading your store details...</p>
              </div>
            ) : (
              <SellerQuestionnaireModal
                isOpen
                variant="page"
                cancelLabel="Back to Market"
                onClose={() => navigate('/market')}
                currentUser={currentUser}
                isPremiumUser={isPremium}
                isAdmin={isAdmin}
                existingProfile={existingProfile}
                onCompleted={(profile) => {
                  setExistingProfile(profile);
                  setSavedProfile(profile);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}
