import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { EMPTY, Observable, catchError, distinctUntilChanged, from, map, mergeMap, of, switchMap, toArray } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { AuthService } from '../../../core/auth/auth.service';
import { Header } from '../../../shared/components/header/header';
import { ProductCard, StorefrontProduct } from '../../../shared/components/product-card/product-card';
import { PublicCatalogProduct, StorefrontApi } from '../services/storefront-api';
import { WishlistApi } from '../services/wishlist-api';

type StoreTab = 'Products' | 'Our Story' | 'Reviews' | 'Policies';
type SortOption = 'default' | 'price-low' | 'price-high' | 'name';
interface ArtisanProduct extends StorefrontProduct { category?: string; }
export interface ArtisanProfile {
  id: string; name: string; location: string; rating: number | null;
  reviewCount: number | null; productCount: number | null; description: string;
  banner: string | null; logo: string | null; verified: boolean | null; story: string;
}

@Component({
  selector: 'app-artisan-storefront',
  standalone: true,
  imports: [Header, RouterLink, ProductCard],
  templateUrl: './artisan-storefront.html',
  styleUrl: './artisan-storefront.scss',
})
export class ArtisanStorefront implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(StorefrontApi);
  private readonly wishlistApi = inject(WishlistApi);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  readonly tabs: StoreTab[] = ['Products', 'Our Story', 'Reviews', 'Policies'];
  readonly selectedTab = signal<StoreTab>('Products');
  readonly artisanId = signal('');
  readonly artisan = signal<ArtisanProfile | null>(null);
  readonly products = signal<ArtisanProduct[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly bannerFailed = signal(false);
  readonly logoFailed = signal(false);
  readonly search = signal('');
  readonly category = signal('');
  readonly sort = signal<SortOption>('default');
  readonly page = signal(1);
  readonly pageSize = 8;
  readonly wishlistBusy = signal(false);
  readonly wishlistReady = signal(false);
  readonly wishlistMessage = signal('');
  readonly wishlistIds = signal<ReadonlySet<string>>(new Set<string>());
  readonly categories = computed(() => [...new Set(this.products().map(p => p.category ?? '').filter(Boolean))].sort((a,b) => a.localeCompare(b)));
  readonly filtered = computed(() => {
    const q = this.search().trim().toLowerCase();
    const category = this.category();
    const items = this.products().filter(p => (!category || p.category === category) && (!q || `${p.name} ${p.category ?? ''}`.toLowerCase().includes(q)));
    switch (this.sort()) {
      case 'price-low': return items.sort((a,b) => a.currency.localeCompare(b.currency) || a.price-b.price);
      case 'price-high': return items.sort((a,b) => a.currency.localeCompare(b.currency) || b.price-a.price);
      case 'name': return items.sort((a,b) => a.name.localeCompare(b.name));
      default: return items;
    }
  });
  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.filtered().length / this.pageSize)));
  readonly visibleProducts = computed(() => {
    const start = (this.page()-1)*this.pageSize;
    const ids = this.wishlistIds();
    return this.filtered().slice(start,start+this.pageSize).map(p => ({...p,isWishlisted:ids.has(p.id)}));
  });
  readonly firstResult = computed(() => this.filtered().length ? (this.page()-1)*this.pageSize+1 : 0);
  readonly lastResult = computed(() => Math.min(this.page()*this.pageSize,this.filtered().length));
  readonly initials = computed(() => (this.artisan()?.name ?? '').trim().split(/\s+/).slice(0,2).map(s=>s.charAt(0).toUpperCase()).join('') || 'CB');

  ngOnInit(): void {
    this.route.paramMap.pipe(
      map(params => params.get('id')?.trim() ?? ''), distinctUntilChanged(),
      switchMap(slug => {
        this.artisanId.set(slug); this.artisan.set(null); this.products.set([]);
        this.selectedTab.set('Products'); this.clearFilters(); this.error.set('');
        this.bannerFailed.set(false); this.logoFailed.set(false); this.loading.set(Boolean(slug));
        if (!slug) { this.error.set('Shop address is missing.'); return EMPTY; }
        return this.api.getShopBySlug(slug).pipe(
          catchError((err: HttpErrorResponse) => {
            this.error.set(err.status === 404 ? 'Shop not found.' : 'Could not load this shop. Please try again.');
            this.loading.set(false); return EMPTY;
          }),
          switchMap(({shop}) => {
            this.artisan.set({id:shop.slug,name:shop.name,location:shop.country_code === 'LK' ? 'Sri Lanka' : shop.country_code,
              description:shop.description,story:shop.description,banner:this.mediaUrl(shop.banner_image_url),logo:this.mediaUrl(shop.profile_image_url),
              rating:null,reviewCount:null,productCount:null,verified:null});
            return this.api.getShopProducts(shop.id).pipe(
              switchMap(items => from(items).pipe(
                mergeMap((item,index) => this.loadProductCard(item).pipe(map(card=>({card,index}))), 6),
                toArray(), map(results=>results.sort((a,b)=>a.index-b.index).map(r=>r.card))
              )),
              catchError(() => { this.error.set('Could not load the products for this shop. Please try again.'); this.loading.set(false); return EMPTY; })
            );
          })
        );
      }),takeUntilDestroyed(this.destroyRef)
    ).subscribe(cards=>{this.setProductsData(cards);this.loading.set(false);});
    this.loadWishlist();
  }
  selectTab(tab: StoreTab): void { this.selectedTab.set(tab); }
  setArtisanData(data: ArtisanProfile): void { if(data.id===this.artisanId()){this.artisan.set(data);this.error.set('');this.loading.set(false);} }
  setProductsData(data: ArtisanProduct[]): void { this.products.set(data);this.page.set(1);this.artisan.update(p=>p?{...p,productCount:data.length}:null); }
  setSearch(value:string):void {this.search.set(value);this.page.set(1);}
  setCategory(value:string):void {this.category.set(value);this.page.set(1);}
  setSort(value:string):void {if(value==='default'||value==='price-low'||value==='price-high'||value==='name'){this.sort.set(value);this.page.set(1);}}
  clearFilters():void {this.search.set('');this.category.set('');this.sort.set('default');this.page.set(1);}
  goToPage(value:number):void {if(value>=1&&value<=this.totalPages()){this.page.set(value);}}
  loadWishlist():void {
    if(this.wishlistBusy())return;
    this.wishlistReady.set(false);
    if(!this.auth.isLoggedIn()){this.wishlistIds.set(new Set());return;}
    this.wishlistBusy.set(true);this.wishlistMessage.set('');
    this.wishlistApi.getWishlist().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next:response=>{this.wishlistIds.set(new Set((response.items??[]).map(i=>String(i.productId))));this.wishlistReady.set(true);this.wishlistBusy.set(false);},
      error:()=>{this.wishlistBusy.set(false);this.wishlistMessage.set('Could not load your wishlist. Select Retry wishlist to try again.');}
    });
  }
  onWishlistClick(id:string):void {
    if(!this.auth.isLoggedIn()){this.wishlistReady.set(false);this.wishlistIds.set(new Set());this.wishlistMessage.set('Please sign in to manage your wishlist.');return;}
    if(this.wishlistBusy())return;
    if(!this.wishlistReady()){this.loadWishlist();return;}
    if(!this.products().some(p=>p.id===id))return;
    const remove=this.wishlistIds().has(id);
    const request:Observable<unknown>=remove?this.wishlistApi.removeFromWishlist(id):this.wishlistApi.addToWishlist(id);
    this.wishlistBusy.set(true);this.wishlistMessage.set('');
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next:()=>{this.wishlistIds.update(old=>{const next=new Set(old);if(remove)next.delete(id);else next.add(id);return next;});this.wishlistMessage.set(remove?'Removed from wishlist.':'Added to wishlist.');this.wishlistBusy.set(false);},
      error:(err:HttpErrorResponse)=>{this.wishlistBusy.set(false);this.wishlistReady.set(false);this.wishlistMessage.set(err.status===401?'Please sign in to manage your wishlist.':'Unable to update wishlist. Select Retry wishlist to refresh.');}
    });
  }
  private loadProductCard(item:PublicCatalogProduct):Observable<ArtisanProduct>{
    return this.api.getProductImages(item.id).pipe(
      map(({items})=>{const [cover]=[...items].sort((a,b)=>a.sort_order-b.sort_order||a.id-b.id);return this.mediaUrl(cover?.image_url??null);}),
      catchError(()=>of(null)),
      map(imageUrl=>({id:String(item.id),name:item.title,price:item.price_cents/100,currency:item.currency,imageUrl,artisanName:item.shop_name,category:item.category_name,rating:null,reviewCount:0,isWishlisted:false}))
    );
  }
  private mediaUrl(path:string|null):string|null {if(!path)return null;try{return new URL(path,new URL(environment.apiBaseUrl,this.document.baseURI).origin).href;}catch{return null;}}
}
