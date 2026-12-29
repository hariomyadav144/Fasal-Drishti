import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import api from '../services/api';
import FarmLocationMap from '../components/FarmLocationMap';
import { 
  User, 
  MapPin, 
  Layers, 
  Sprout, 
  Droplets, 
  Edit3, 
  Check, 
  Plus, 
  Trash2, 
  Phone, 
  Mail,
  ShieldCheck,
  LogOut,
  AlertTriangle,
  ExternalLink,
  Lock
} from 'lucide-react';

export default function FarmProfile() {
  const { user, profile, farm, currentCrop, refreshUser, logout } = useAuth();
  const { lang, t } = useLanguage();

  const [crops, setCrops] = useState([]);
  const [isEditing, setIsEditing] = useState(false);
  const [editData, setEditData] = useState({
    name: user?.name || '',
    state: profile?.state || '',
    district: profile?.district || '',
    village: profile?.village || '',
    farmSize: farm?.farmSize ?? '',
    landUnit: farm?.landUnit || 'Acres',
    soilType: farm?.soilType || '',
    irrigationMethod: farm?.irrigationMethod || '',
  });

  useEffect(() => {
    if (!isEditing) {
      setEditData({
        name: user?.name || '',
        state: profile?.state || '',
        district: profile?.district || '',
        village: profile?.village || '',
        farmSize: farm?.farmSize ?? '',
        landUnit: farm?.landUnit || 'Acres',
        soilType: farm?.soilType || '',
        irrigationMethod: farm?.irrigationMethod || '',
      });
    }
  }, [user, profile, farm, isEditing]);

  const [showAddCropModal, setShowAddCropModal] = useState(false);
  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [newCropData, setNewCropData] = useState({
    cropName: 'Tomato',
    variety: 'Hybrid F1',
    cropStage: 'Vegetative Stage',
    areaAllocated: 2.0,
  });

  const fetchCrops = async () => {
    try {
      const res = await api.get('/crops');
      if (res.data.success) {
        setCrops(res.data.data);
      }
    } catch (e) {
      console.warn('Error fetching crops:', e.message);
    }
  };

  useEffect(() => {
    fetchCrops();
  }, []);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    try {
      await api.post('/farmer/onboarding', editData);
      await refreshUser();
      setIsEditing(false);
    } catch (e) {
      console.error('Error saving profile:', e);
    }
  };

  const handleAddCrop = async (e) => {
    e.preventDefault();
    try {
      await api.post('/crops', newCropData);
      setShowAddCropModal(false);
      fetchCrops();
      await refreshUser();
    } catch (e) {
      console.error('Error adding crop:', e);
    }
  };

  const handleSetActiveCrop = async (cropId) => {
    try {
      await api.put(`/crops/${cropId}/set-active`);
      fetchCrops();
      await refreshUser();
    } catch (e) {
      console.error('Error activating crop:', e);
    }
  };

  const handleDeleteCrop = async (cropId) => {
    if (!window.confirm('Delete this crop record?')) return;
    try {
      await api.delete(`/crops/${cropId}`);
      fetchCrops();
      await refreshUser();
    } catch (e) {
      console.error('Error deleting crop:', e);
    }
  };

  const handleDeleteAccountSubmit = async (e) => {
    e.preventDefault();
    setDeleteError('');
    if (!deletePassword) {
      setDeleteError(lang === 'hi' ? 'कृपया पुष्टि के लिए अपना पासवर्ड दर्ज करें।' : 'Please enter your password to confirm deletion.');
      return;
    }
    setIsDeletingAccount(true);
    try {
      const res = await api.delete('/auth/account', { data: { password: deletePassword } });
      if (res.data?.success) {
        const uid = String(user?._id || user?.id || '');
        try {
          if (uid) {
            localStorage.removeItem(`farms_data_usr_${uid}`);
            localStorage.removeItem(`active_farm_id_usr_${uid}`);
            localStorage.removeItem(`krishi_active_field_usr_${uid}`);
            localStorage.removeItem(`krishi_dash_cache_${uid}`);
            localStorage.removeItem(`krishi_current_crop_${uid}`);
            Object.keys(localStorage).forEach((k) => {
              if (k.includes(uid)) localStorage.removeItem(k);
            });
          }
        } catch (_) {}
        setShowDeleteAccountModal(false);
        await logout();
      } else {
        setDeleteError(res.data?.message || 'Failed to delete account.');
      }
    } catch (err) {
      setDeleteError(err.response?.data?.message || (lang === 'hi' ? 'गलत पासवर्ड या सर्वर त्रुटि।' : 'Incorrect password or server error.'));
    } finally {
      setIsDeletingAccount(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto p-4 sm:p-6 space-y-6 pb-24 md:pb-10">
      
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h2 className="text-2xl font-black text-slate-900">{t('profile.title')}</h2>
          <p className="text-xs text-slate-600">Farmer ID: {user?._id?.substring(0, 10)}...</p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsEditing(!isEditing)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-slate-800 hover:bg-slate-50 text-xs font-bold transition shadow-xs"
          >
            <Edit3 className="w-4 h-4 text-agri-600" />
            <span>{isEditing ? (lang === 'hi' ? 'रद्द करें' : 'Cancel Edit') : t('profile.editProfile')}</span>
          </button>
          <button
            onClick={logout}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-red-700 hover:bg-red-100 text-xs font-bold transition shadow-xs"
            title="Log Out"
          >
            <LogOut className="w-4 h-4 text-red-600" />
            <span>{t('nav.logout')}</span>
          </button>
        </div>
      </div>

      {/* Edit Form */}
      {isEditing ? (
        <form onSubmit={handleSaveProfile} className="agri-card p-6 bg-white border-agri-300 shadow-md space-y-4">
          <h3 className="font-extrabold text-sm text-slate-900 pb-2 border-b border-slate-100">
            {lang === 'hi' ? 'खेत और किसान विवरण संपादित करें' : 'Edit Farm & Farmer Profile'}
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Full Name</label>
              <input
                type="text"
                value={editData.name}
                onChange={(e) => setEditData({ ...editData, name: e.target.value })}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Village / Area</label>
              <input
                type="text"
                value={editData.village}
                onChange={(e) => setEditData({ ...editData, village: e.target.value })}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase mb-1">District</label>
              <input
                type="text"
                value={editData.district}
                onChange={(e) => setEditData({ ...editData, district: e.target.value })}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase mb-1">State</label>
              <input
                type="text"
                value={editData.state}
                onChange={(e) => setEditData({ ...editData, state: e.target.value })}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Farm Size</label>
              <input
                type="number"
                step="0.5"
                value={editData.farmSize}
                onChange={(e) => setEditData({ ...editData, farmSize: e.target.value })}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Soil Type</label>
              <select
                value={editData.soilType}
                onChange={(e) => setEditData({ ...editData, soilType: e.target.value })}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
              >
                <option value="Black Soil / Regur">Black Soil / Regur</option>
                <option value="Alluvial">Alluvial</option>
                <option value="Red & Yellow">Red & Yellow</option>
                <option value="Laterite">Laterite</option>
                <option value="Sandy Loam">Sandy Loam</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Irrigation Method</label>
              <select
                value={editData.irrigationMethod}
                onChange={(e) => setEditData({ ...editData, irrigationMethod: e.target.value })}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
              >
                <option value="Drip Irrigation">Drip Irrigation</option>
                <option value="Sprinkler System">Sprinkler System</option>
                <option value="Flood / Canal">Flood / Canal</option>
                <option value="Tube Well">Tube Well</option>
                <option value="Rainfed">Rainfed</option>
              </select>
            </div>
          </div>

          <div className="pt-2">
            <button
              type="submit"
              className="agri-btn-primary py-2.5 px-6 text-xs font-bold"
            >
              <Check className="w-4 h-4" />
              <span>{t('profile.saveChanges')}</span>
            </button>
          </div>
        </form>
      ) : null}

      {/* Info Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        
        {/* Personal & Contact Details */}
        <div className="agri-card p-5 bg-white border-slate-200 shadow-sm space-y-3">
          <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
            <User className="w-5 h-5 text-agri-600" />
            <h4 className="font-bold text-sm text-slate-900">{t('profile.personalInfo')}</h4>
          </div>

          <div className="space-y-2 text-xs">
            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-bold">Farmer Name</span>
              <span className="font-bold text-slate-900 text-sm">{user?.name || '—'}</span>
            </div>

            <div className="flex items-center gap-2 text-slate-700">
              <Phone className="w-3.5 h-3.5 text-slate-400" />
              <span>{user?.phone || '—'}</span>
            </div>

            <div className="flex items-center gap-2 text-slate-700">
              <Mail className="w-3.5 h-3.5 text-slate-400" />
              <span>{user?.email || '—'}</span>
            </div>

            <div className="flex items-center gap-2 text-slate-700">
              <MapPin className="w-3.5 h-3.5 text-slate-400" />
              <span>{[profile?.village, profile?.district, profile?.state].filter(Boolean).join(', ') || '—'}</span>
            </div>
          </div>
        </div>

        {/* Farm & Agronomic Setup */}
        <div className="agri-card p-5 bg-white border-slate-200 shadow-sm space-y-3">
          <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
            <Layers className="w-5 h-5 text-agri-600" />
            <h4 className="font-bold text-sm text-slate-900">{t('profile.farmInfo')}</h4>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
              <span className="text-slate-500 block text-[10px]">Total Holding</span>
              <span className="font-bold text-slate-900 text-sm mt-0.5 block">
                {farm?.farmSize ? `${farm.farmSize} ${farm?.landUnit || 'Acres'}` : '—'}
              </span>
            </div>

            <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
              <span className="text-slate-500 block text-[10px]">Soil Type</span>
              <span className="font-bold text-slate-900 text-xs mt-0.5 block truncate">
                {farm?.soilType || '—'}
              </span>
            </div>

            <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
              <span className="text-slate-500 block text-[10px]">Irrigation</span>
              <span className="font-bold text-slate-900 text-xs mt-0.5 block truncate">
                {farm?.irrigationMethod || '—'}
              </span>
            </div>

            <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
              <span className="text-slate-500 block text-[10px]">Water Source</span>
              <span className="font-bold text-slate-900 text-xs mt-0.5 block truncate">
                {farm?.waterSource || 'Borewell & Pond'}
              </span>
            </div>
          </div>
        </div>

      </div>

      {/* Interactive OpenStreetMap Farm Location Viewer */}
      <FarmLocationMap 
        initialName={profile?.village ? `${profile.village}${profile.district ? `, ${profile.district}` : ''}` : ''}
        onLocationSelect={({ lat, lng, locationName }) => {
          console.log('Profile location updated to:', locationName, lat, lng);
        }}
      />

      {/* Cultivated Crops Management */}
      <div className="agri-card p-5 bg-white border-slate-200 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sprout className="w-5 h-5 text-agri-600" />
            <h4 className="font-bold text-sm text-slate-900">{t('profile.cropsInfo')}</h4>
          </div>

          <button
            onClick={() => setShowAddCropModal(true)}
            className="flex items-center gap-1 text-xs font-bold text-agri-700 bg-agri-50 px-3 py-1.5 rounded-xl border border-agri-200 hover:bg-agri-100"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add New Crop</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {crops.map((crop) => (
            <div
              key={crop._id}
              className={`p-4 rounded-2xl border transition-all ${
                crop.isCurrent
                  ? 'bg-agri-50/70 border-agri-400 ring-1 ring-agri-300'
                  : 'bg-white border-slate-200'
              }`}
            >
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <h5 className="font-extrabold text-sm text-slate-900">{crop.cropName}</h5>
                    {crop.isCurrent && (
                      <span className="text-[10px] uppercase font-bold bg-emerald-600 text-white px-2 py-0.2 rounded-full">
                        Active Main
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {crop.variety} • {crop.areaAllocated} Acres
                  </p>
                  <p className="text-[11px] text-slate-600 mt-1">
                    Stage: <span className="font-semibold">{crop.cropStage}</span> • Health: <span className="font-semibold text-emerald-700">{crop.healthStatus} ({crop.healthScore}%)</span>
                  </p>
                </div>

                <div className="flex items-center gap-1">
                  {!crop.isCurrent && (
                    <button
                      onClick={() => handleSetActiveCrop(crop._id)}
                      className="text-[10px] font-bold text-agri-700 bg-white px-2 py-1 rounded-lg border border-slate-200 hover:bg-agri-50"
                      title="Set as active crop"
                    >
                      Make Active
                    </button>
                  )}
                  <button
                    onClick={() => handleDeleteCrop(crop._id)}
                    className="text-slate-300 hover:text-red-500 p-1"
                    title="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Add Crop Modal */}
      {showAddCropModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-md w-full shadow-2xl border border-slate-200 space-y-4">
            <h3 className="font-extrabold text-base text-slate-900">Add Crop to Farm</h3>
            <form onSubmit={handleAddCrop} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Crop Type</label>
                <select
                  value={newCropData.cropName}
                  onChange={(e) => setNewCropData({ ...newCropData, cropName: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                >
                  <option value="Tomato">Tomato</option>
                  <option value="Rice / Paddy">Rice / Paddy</option>
                  <option value="Wheat">Wheat</option>
                  <option value="Cotton">Cotton</option>
                  <option value="Potato">Potato</option>
                  <option value="Onion">Onion</option>
                  <option value="Sugarcane">Sugarcane</option>
                  <option value="Chilli / Pepper">Chilli / Pepper</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Variety Name</label>
                <input
                  type="text"
                  value={newCropData.variety}
                  onChange={(e) => setNewCropData({ ...newCropData, variety: e.target.value })}
                  placeholder="e.g. Abhinav F1"
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Growth Stage</label>
                <select
                  value={newCropData.cropStage}
                  onChange={(e) => setNewCropData({ ...newCropData, cropStage: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                >
                  <option value="Sowing / Germination">Sowing / Germination</option>
                  <option value="Vegetative Stage">Vegetative Stage</option>
                  <option value="Flowering Stage">Flowering Stage</option>
                  <option value="Fruit / Pod Formation">Fruit / Pod Formation</option>
                  <option value="Harvesting">Harvesting</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Area (Acres)</label>
                <input
                  type="number"
                  step="0.5"
                  value={newCropData.areaAllocated}
                  onChange={(e) => setNewCropData({ ...newCropData, areaAllocated: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                />
              </div>

              <div className="flex gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowAddCropModal(false)}
                  className="flex-1 py-2.5 bg-slate-100 text-slate-700 rounded-xl font-bold text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 agri-btn-primary py-2.5 text-xs font-bold"
                >
                  Add Crop
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Privacy Policy & Logout Action Bar */}
      <div className="pt-4 border-t border-slate-200 space-y-3 flex flex-col items-center">
        <a
          href="https://hariomyadav144.github.io/Fasal-Drishti/privacy-policy.html"
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs font-bold text-emerald-700 hover:text-emerald-800 hover:underline inline-flex items-center gap-1"
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>{lang === 'hi' ? 'गोपनीयता नीति (Privacy Policy)' : 'Privacy Policy'}</span>
          <ExternalLink className="w-3 h-3" />
        </a>

        <button
          onClick={logout}
          className="flex items-center justify-center gap-2 w-full max-w-sm py-3 px-4 bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 font-bold rounded-2xl transition shadow-sm text-xs"
        >
          <LogOut className="w-4 h-4 text-red-600" />
          <span>{t('nav.logout')} ({lang === 'hi' ? 'लॉग आउट' : 'Sign Out'})</span>
        </button>

        {user?.role !== 'admin' && (
          <button
            type="button"
            id="btn-open-delete-account"
            onClick={() => {
              setDeletePassword('');
              setDeleteError('');
              setShowDeleteAccountModal(true);
            }}
            className="flex items-center justify-center gap-1.5 w-full max-w-sm py-2.5 px-4 bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 font-bold rounded-2xl transition text-xs"
          >
            <Trash2 className="w-3.5 h-3.5 text-rose-600" />
            <span>{lang === 'hi' ? 'खाता स्थायी रूप से हटाएं (Delete Account)' : 'Delete My Account Permanently'}</span>
          </button>
        )}
      </div>

      {/* Permanent Account Deletion Confirmation Modal */}
      {showDeleteAccountModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-md w-full shadow-2xl border border-rose-200 space-y-4">
            <div className="flex items-center gap-2.5 text-rose-700">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="font-black text-base">
                {lang === 'hi' ? 'खाता स्थायी रूप से हटाएं?' : 'Permanently Delete Account?'}
              </h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {lang === 'hi'
                ? 'यह क्रिया आपके किसान खाते, सभी मैप किए गए खेतों, फसल रिकॉर्ड, स्कैन इतिहास और अलर्ट को स्थायी रूप से हटा देगी। इसे वापस नहीं किया जा सकता।'
                : 'This will permanently erase your farmer account, all mapped field polygons, crop records, scan history, health analytics, and alerts. This action cannot be undone.'}
            </p>
            {deleteError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
                {deleteError}
              </div>
            )}
            <form onSubmit={handleDeleteAccountSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  {lang === 'hi' ? 'पुष्टि के लिए पासवर्ड दर्ज करें *' : 'Enter Password to Confirm *'}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    id="input-delete-account-password"
                    type="password"
                    required
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                    placeholder={lang === 'hi' ? 'अपना पासवर्ड दर्ज करें' : 'Enter your password'}
                    className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-rose-500"
                  />
                </div>
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowDeleteAccountModal(false)}
                  disabled={isDeletingAccount}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs"
                >
                  {lang === 'hi' ? 'रद्द करें' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  id="btn-confirm-delete-account"
                  disabled={isDeletingAccount}
                  className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold text-xs disabled:opacity-60"
                >
                  {isDeletingAccount
                    ? (lang === 'hi' ? 'हटाया जा रहा है...' : 'Deleting...')
                    : (lang === 'hi' ? 'स्थायी रूप से हटाएं' : 'Delete Forever')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
